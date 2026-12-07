import Link from 'next/link';
import { Table } from '@heroui/react';
import { AlertIcon, BotIcon, ChartIcon, CheckCircleIcon, LayersIcon } from '@/components/Icons';
import { ApiErrorPanel, Help, settle } from '@/components/ui';
import { type Delta } from '@/lib/insights';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { toolFlags, toolUsageChanges, verdict, versionRows } from '@/lib/agents';
import { checkMatrix, passRate } from '@/lib/evals';
import { definitionLabel, problemHref } from '@/lib/outcomes';
import { fmtBytes } from '@/lib/context';
import { formatCost, formatCount, formatDuration, formatPercent, formatRelative } from '@/lib/format';
import { WINDOWS, WINDOW_MS, asWindow, one } from '@/lib/ids';
import { topicRows, topicsSummary } from '@/lib/topics';
import { AgentTabs } from './AgentTabs';
import { AgentScope } from './AgentScope';
import { PassportPanel } from './PassportPanel';
import { ContractCenter } from './ContractCenter';
import { Grading } from './Grading';
import { gradingOn } from '@/lib/grading';
import { PageHeader } from '@/components/PageHeader';
import { RouteButton } from '@/components/RouteButton';
import { AgentTable } from './AgentTable';

export const dynamic = 'force-dynamic';

const WINDOW_LABEL = { '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' } as const;
const PREVIOUS = { '24h': 'previous 24 hours', '7d': 'previous 7 days', '30d': 'previous 30 days' } as const;
const PERIOD = { '24h': '24-hour period', '7d': '7-day period', '30d': '30-day period' } as const;

function Change({ d }: { d?: Delta }) {
  if (!d || d.direction === 'flat' || d.direction === 'new') return null;
  const cls = d.good === undefined ? 'delta-neutral' : d.good ? 'delta-good' : 'delta-bad';
  return <div className={`delta ${cls}`} style={{ fontSize: 11.5, display: 'block' }}>{d.text}</div>;
}

export default async function AgentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession('/agents');
  const sp = await searchParams;
  const window = asWindow(one(sp.window) ?? '7d');
  const [ins, tools, econ, features] = await Promise.all([
    settle(api.insights(window)),
    settle(api.tools(window)),
    settle(api.economics(window)),
    settle(api.features()),
  ]);
  const ledgerOn = features.ok && features.data.features.includes('ledger');
  const learningFlag = features.ok && features.data.features.includes('learning_loop');
  const passportsOn = features.ok && features.data.features.includes('passports');
  const gradingFlag = features.ok && gradingOn(features.data.features);
  const agents = ins.ok ? ins.data.agents : [];
  const requested = one(sp.agent);
  const agent = requested !== undefined && agents.some((a) => a.agent === requested) ? requested : agents[0]?.agent;
  const [versions, checks, usage, topics] =
    agent !== undefined
      ? await Promise.all([
          settle(api.agentVersions(agent, window)),
          settle(api.agentChecks(agent, window)),
          settle(api.toolUsage(agent, window)),
          settle(api.agentTopics(agent, window)),
        ])
      : [undefined, undefined, undefined, undefined];
  const [grading, outcomeSettings] =
    gradingFlag && agent !== undefined
      ? await Promise.all([settle(api.grading(window, agent)), settle(api.outcomeSettings())])
      : [undefined, undefined];
  const topicList = topics?.ok ? topicRows(topics.data.topics) : [];
  const topicLine = topics?.ok ? topicsSummary(topics.data.topics, PREVIOUS[window]) : null;
  const usageChange = usage?.ok ? toolUsageChanges(usage.data.versions) : null;
  // A recent run of each compared version, to open side by side.
  const from = new Date(Date.now() - WINDOW_MS[window]).toISOString();
  const latest = async (version: string) => {
    if (!agent || !version) return undefined;
    const r = await settle(api.runs({ agent, version, from, limit: '1' }));
    return r.ok ? r.data.runs[0]?.trace_id : undefined;
  };
  const [runNow, runBefore] = usageChange ? await Promise.all([latest(usageChange.version), latest(usageChange.previous)]) : [undefined, undefined];
  const matrix = checks?.ok ? checkMatrix(checks.data) : null;
  const scoreVersions = checks?.ok ? [...new Set(checks.data.scores.map((s) => s.version))] : [];
  const scoreNames = checks?.ok ? [...new Set(checks.data.scores.map((s) => s.name))] : [];
  const rows = versions?.ok ? versionRows(versions.data.versions) : [];
  const econRows = econ.ok ? econ.data.agents.filter((e) => e.agent === agent) : [];
  const summary = verdict(rows);
  const now = Date.now();
  const q = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(o)) if (v !== undefined && !(k === 'window' && v === '7d')) p.set(k, v);
    const s = p.toString();
    return s ? `/agents?${s}` : '/agents';
  };
  const totalRuns = rows.reduce((sum, row) => sum + row.v.runs, 0);
  const totalFailures = rows.reduce((sum, row) => sum + row.v.failed_runs, 0);
  const aggregateFailureRate = totalRuns ? totalFailures / totalRuns : 0;
  const comparisonSubtitle = agent
    ? `${agent} · compared with the previous ${PERIOD[window]}`
    : `Compared with the previous ${PERIOD[window]}`;

  return (
    <div className="operations-page">
      <PageHeader
        icon={<BotIcon />}
        eyebrow="Performance"
        title="Agents"
        description={`${WINDOW_LABEL[window]} · compare versions, check tools`}
        meta={
          <div className="seg" role="group" aria-label="Time range">
            {WINDOWS.map((w) => (
              <Link key={w} href={q({ agent, window: w })} aria-current={w === window ? 'true' : undefined}>
                {w === '24h' ? 'Today' : w}
              </Link>
            ))}
          </div>
        }
      />
      {ledgerOn || learningFlag ? <AgentTabs agent={agent} current="overview" ledger={ledgerOn} learning={learningFlag} /> : null}
      <AgentScope
        agents={agents.map((item) => item.agent)}
        agent={agent}
        hrefForAgent={(name) => q({ agent: name, window })}
        metrics={[
          { label: 'Runs', value: formatCount(totalRuns) },
          { label: 'Versions', value: formatCount(rows.length) },
          { label: 'Failure rate', value: formatPercent(aggregateFailureRate) },
        ]}
      />

      <div className="workspace-page">
      {agent !== undefined ? (
        <ContractCenter
          agent={agent}
          window={window}
          checks={checks?.ok ? checks.data : undefined}
          grading={grading?.ok ? grading.data : undefined}
          passportsOn={passportsOn}
        />
      ) : null}
      <nav className="section-jump" aria-label="Agent sections">
        <span className="sub">Jump to</span>
        <a href="#versions-h">Reliability</a>
        <a href="#economics-h">Cost</a>
        <a href="#checks-h">Evals</a>
        <a href="#topics-h">User signals</a>
        <a href="#tools-h">Tools</a>
      </nav>

      {!ins.ok ? <ApiErrorPanel error={ins.error} /> : null}

      {passportsOn && agent !== undefined ? <PassportPanel agent={agent} window={window} /> : null}

      <section className="bindle-surface bindle-surface-flush" style={{ marginBottom: 16 }} aria-labelledby="versions-h">
        <div className="section-title section-title-rich">
          <div className="section-title-copy">
            <h2 id="versions-h" className="h-icon">
              <BotIcon />
              Version performance
            </h2>
            <span className="sub">{comparisonSubtitle}</span>
          </div>
        </div>
        {agents.length === 0 ? (
          <div className="empty">No runs in this period.</div>
        ) : (
          <>
            {summary ? (
              <div className="banner-detail" style={{ padding: '10px 18px 0' }} role="status">
                {summary}
              </div>
            ) : null}
            {versions && !versions.ok ? (
              <div style={{ padding: 18 }}>
                <ApiErrorPanel error={versions.error} />
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <AgentTable ariaLabel="Agent versions" className="mt-2">
                  <Table.Header>
                      <Table.Column isRowHeader>Version</Table.Column>
                      <Table.Column>Runs</Table.Column>
                      <Table.Column>Failed</Table.Column>
                      <Table.Column>Cost / run</Table.Column>
                      <Table.Column>p95</Table.Column>
                      <Table.Column>Steps / run</Table.Column>
                      <Table.Column>
                        Cache <Help>Share of input tokens served from the prompt cache.</Help>
                      </Table.Column>
                      <Table.Column>
                        Tool errors
                      </Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {rows.map((r) => (
                      <Table.Row key={r.v.version || '(none)'}>
                        <Table.Cell>
                          <Link href={`/runs?${new URLSearchParams({ ...(window === '24h' ? {} : { range: window }), ...(agent ? { agent } : {}) })}`}>
                            <b>{r.v.version || 'unversioned'}</b>
                          </Link>
                          <div className="sub">Last run {formatRelative(r.v.last_run_start, now)}</div>
                        </Table.Cell>
                        <Table.Cell>{formatCount(r.v.runs)}</Table.Cell>
                        <Table.Cell>
                          {formatPercent(r.failureRate)}
                          <Change d={r.vs?.failureRate} />
                        </Table.Cell>
                        <Table.Cell>
                          {formatCost(r.costPerRun, r.v.cost_partial)}
                          <Change d={r.vs?.costPerRun} />
                        </Table.Cell>
                        <Table.Cell>
                          {formatDuration(r.v.p95_run_ms)}
                          <Change d={r.vs?.p95} />
                        </Table.Cell>
                        <Table.Cell>
                          {r.v.avg_steps.toFixed(1)}
                          <Change d={r.vs?.steps} />
                        </Table.Cell>
                        <Table.Cell>{r.v.input_tokens ? formatPercent(r.cacheRate) : '–'}</Table.Cell>
                        <Table.Cell>
                          {r.v.tool_calls ? formatPercent(r.toolErrorRate) : '–'}
                          <Change d={r.vs?.toolErrorRate} />
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </AgentTable>
              </div>
            )}
            {usageChange ? (
              <div style={{ padding: '12px 18px 0' }} aria-labelledby="paths-h">
                <h3 id="paths-h" style={{ margin: '0 0 6px', fontSize: 14 }}>
                  Tool calls per run: {usageChange.version || 'unversioned'} vs {usageChange.previous || 'unversioned'}
                </h3>
                {usageChange.rows.some((r) => r.note) ? (
                  <ul className="story-lines">
                    {usageChange.rows
                      .filter((r) => r.note)
                      .slice(0, 5)
                      .map((r) => (
                        <li key={r.tool} className="t-neutral">
                          <span className="dot" aria-hidden="true">
                            •
                          </span>
                          <span>{r.note}</span>
                        </li>
                      ))}
                  </ul>
                ) : (
                  <div className="sub">Both versions call their tools about as often per run.</div>
                )}
                <AgentTable ariaLabel="Tool calls per run" className="mt-1">
                  <Table.Header>
                      <Table.Column isRowHeader>Tool</Table.Column>
                      <Table.Column>{usageChange.version || 'unversioned'}</Table.Column>
                      <Table.Column>{usageChange.previous || 'unversioned'}</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {usageChange.rows.slice(0, 8).map((r) => (
                      <Table.Row key={r.tool}>
                        <Table.Cell className="mono">{r.tool}</Table.Cell>
                        <Table.Cell>{r.now.toFixed(1)}</Table.Cell>
                        <Table.Cell>{r.before.toFixed(1)}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </AgentTable>
                {runNow && runBefore ? (
                  <RouteButton href={`/traces/compare?a=${runBefore}&b=${runNow}`} variant="secondary" size="sm" className="agent-action-button" >
                    Compare a recent run of each
                  </RouteButton>
                ) : null}
              </div>
            ) : null}
            <p className="sub" style={{ padding: '8px 18px 14px', margin: 0 }}>
              Versions come from <code>bindle.init(version=…)</code>. Changes are shown when both versions have at least 5 runs.
            </p>
          </>
        )}
      </section>

      {agent !== undefined && grading && outcomeSettings ? (
        <Grading agent={agent} window={window} grading={grading} settings={outcomeSettings} />
      ) : null}

      {agent !== undefined ? (
        <section className="bindle-surface bindle-surface-flush" style={{ marginBottom: 16 }} aria-labelledby="economics-h">
          <div className="section-title section-title-rich">
            <div className="section-title-copy">
              <h2 id="economics-h" className="h-icon">
                <CheckCircleIcon />
                Cost per successful outcome
              </h2>
              <span className="sub">{agent} · spend and waste by version · {WINDOW_LABEL[window].toLowerCase()}</span>
            </div>
            <RouteButton
              href={problemHref({ kind: 'failed_runs', agent, window })}
              variant="primary"
              size="sm"
              className="agent-action-button"
            >
              <AlertIcon />
              Create eval cases
            </RouteButton>
          </div>
          {!econ.ok ? (
            <div style={{ padding: 18 }}>
              <ApiErrorPanel error={econ.error} />
            </div>
          ) : econRows.length === 0 ? (
            <div className="empty">No runs in this period.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <AgentTable ariaLabel="Cost per successful outcome" className="mt-2">
                <Table.Header>
                    <Table.Column isRowHeader>Version</Table.Column>
                    <Table.Column>Runs</Table.Column>
                    <Table.Column>
                      Successful <Help>Runs with a good outcome: from bindle.outcome() when the agent sends outcomes, otherwise runs with no failed step and no thumbs down.</Help>
                    </Table.Column>
                    <Table.Column>Spend</Table.Column>
                    <Table.Column>
                      Per success <Help>All priced spend of the version divided by its successful outcomes: what one good result costs, failures included.</Help>
                    </Table.Column>
                    <Table.Column>
                      Wasted <Help>Spend on failed runs, runs whose outcome failed, and (without outcomes) runs users disliked.</Help>
                    </Table.Column>
                </Table.Header>
                <Table.Body>
                  {econRows.map((e) => {
                    const partial = e.unknown_cost_runs > 0;
                    return (
                      <Table.Row key={e.version || '(none)'}>
                        <Table.Cell>
                          <b>{e.version || 'unversioned'}</b>
                          <div className="sub">{definitionLabel(e.definition)}</div>
                        </Table.Cell>
                        <Table.Cell>{formatCount(e.runs)}</Table.Cell>
                        <Table.Cell>
                          {formatCount(e.successes)}
                          {e.runs ? <div className="sub">{formatPercent(e.successes / e.runs)}</div> : null}
                        </Table.Cell>
                        <Table.Cell>
                          <span title={partial ? `${e.unknown_cost_runs} runs had model calls with no known price` : undefined}>
                            {formatCost(e.cost_usd, partial)}
                          </span>
                        </Table.Cell>
                        <Table.Cell>{e.cost_per_success_usd === null ? '–' : formatCost(e.cost_per_success_usd, partial)}</Table.Cell>
                        <Table.Cell>
                          {formatCost(e.wasted_usd, partial)}
                          {e.cost_usd > 0 ? <div className="sub">{formatPercent(e.wasted_usd / e.cost_usd)} of spend</div> : null}
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </AgentTable>
            </div>
          )}
          <p className="sub" style={{ padding: '8px 18px 14px', margin: 0 }}>
            Send <code>bindle.outcome(&quot;ticket_resolved&quot;)</code> when a run does its job (or <code>success=False</code> when it doesn&apos;t) to measure real outcomes. Unpriced model calls are never estimated: amounts marked as partial are a lower bound.
          </p>
        </section>
      ) : null}

      {agent !== undefined ? (
        <section className="bindle-surface bindle-surface-flush" style={{ marginBottom: 16 }} aria-labelledby="checks-h">
          <div className="section-title section-title-rich">
            <div className="section-title-copy">
              <h2 id="checks-h" className="h-icon">
                <CheckCircleIcon />
                Checks and scores
              </h2>
              <span className="sub">{agent} · evaluation results by version · {WINDOW_LABEL[window].toLowerCase()}</span>
            </div>
            <RouteButton href="/evals" variant="secondary" size="sm" className="agent-action-button">
              <CheckCircleIcon />
              Configure checks
            </RouteButton>
          </div>
          {checks && !checks.ok ? (
            <div style={{ padding: 18 }}>
              <ApiErrorPanel error={checks.error} />
            </div>
          ) : !matrix || (matrix.rows.length === 0 && scoreNames.length === 0) ? (
            <div className="empty">
              No checks or scores for this agent yet. <Link href="/evals">Add a check</Link>, or send scores with <code>bindle.score()</code>.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <AgentTable ariaLabel="Checks and scores" className="mt-2">
                <Table.Header>
                    <Table.Column isRowHeader>Check</Table.Column>
                    {(matrix.rows.length ? matrix.versions : scoreVersions).map((v) => (
                      <Table.Column key={v || '(none)'}>
                        {v || 'unversioned'}
                      </Table.Column>
                    ))}
                </Table.Header>
                <Table.Body>
                  {matrix.rows.map((row) => (
                    <Table.Row key={row.name}>
                      <Table.Cell>{row.name}</Table.Cell>
                      {row.cells.map((c, i) => {
                        const pr = c ? passRate(c) : null;
                        return (
                          <Table.Cell key={i}>
                            <span title={c ? `${c.passed} passed, ${c.failed} failed, ${c.skipped} skipped` : undefined}>
                              {pr === null ? '–' : formatPercent(pr)}
                            </span>
                          </Table.Cell>
                        );
                      })}
                    </Table.Row>
                  ))}
                  {scoreNames.map((name) => (
                    <Table.Row key={`score:${name}`}>
                      <Table.Cell>
                        {name} <span className="badge">score</span>
                      </Table.Cell>
                      {(matrix.rows.length ? matrix.versions : scoreVersions).map((v) => {
                        const s = checks!.ok ? checks!.data.scores.find((x) => x.name === name && x.version === v) : undefined;
                        const graded = s ? s.passed + s.failed : 0;
                        return (
                          <Table.Cell key={v || '(none)'}>
                            <span title={s ? `${s.count} scores` : undefined}>
                              {!s ? '–' : graded ? formatPercent(s.passed / graded) : s.valued ? s.average.toFixed(2) : '–'}
                            </span>
                          </Table.Cell>
                        );
                      })}
                    </Table.Row>
                  ))}
                </Table.Body>
              </AgentTable>
            </div>
          )}
          <p className="sub" style={{ padding: '8px 18px 14px', margin: 0 }}>
            Checks run on up to 100 recent runs per version. Scores come from <code>bindle.score()</code>: pass rate when they pass or fail, else the average value.
          </p>
        </section>
      ) : null}

      {agent !== undefined ? (
        <section className="bindle-surface bindle-surface-flush" style={{ marginBottom: 16 }} aria-labelledby="topics-h">
          <div className="section-title section-title-rich">
            <div className="section-title-copy">
              <h2 id="topics-h" className="h-icon">
                <ChartIcon />
                What users ask about
              </h2>
              <span className="sub">
                {agent || 'Unnamed agent'} · compared with the {PREVIOUS[window]}{' '}
                <Help>
                  Words in users&apos; messages (the last user message sent to the model, or the agent&apos;s input) that appear in a clearly larger share of runs
                  than in the period before, or that are new. Each run counts once. Needs content capture on.
                </Help>
              </span>
            </div>
          </div>
          {!topics?.ok ? (
            <div style={{ padding: 18 }}>{topics ? <ApiErrorPanel error={topics.error} /> : null}</div>
          ) : topicList.length === 0 ? (
            <div className="empty">{topicLine ? `${topicLine} No new or rising topics.` : 'No user messages in this period.'}</div>
          ) : (
            <>
              {topicLine ? (
                <p className="sub" style={{ padding: '8px 18px 0', margin: 0 }}>
                  {topicLine}
                </p>
              ) : null}
              <div style={{ overflowX: 'auto' }}>
                <AgentTable ariaLabel="User topics" className="mt-2">
                  <Table.Header>
                      <Table.Column isRowHeader>Topic</Table.Column>
                      <Table.Column>Change</Table.Column>
                      <Table.Column>Example runs</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {topicList.map((t) => (
                      <Table.Row key={t.term}>
                        <Table.Cell>
                          <b>{t.term}</b>{' '}
                          <span className={`badge${t.kind === 'new' ? ' badge-warn' : ''}`} style={{ marginLeft: 6 }}>
                            {t.kind === 'new' ? 'New' : 'Rising'}
                          </span>
                        </Table.Cell>
                        <Table.Cell>{t.detail}</Table.Cell>
                        <Table.Cell>
                          {t.examples.length === 0 ? (
                            <span className="sub">–</span>
                          ) : (
                            t.examples.map((id, i) => (
                              <span key={id}>
                                {i > 0 ? ', ' : ''}
                                <Link href={`/traces/${id}`} className="mono">
                                  {id.slice(0, 8)}
                                </Link>
                              </span>
                            ))
                          )}
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </AgentTable>
              </div>
            </>
          )}
          <p className="sub" style={{ padding: '8px 18px 14px', margin: 0 }}>
            Topics come from word statistics, not a model: no message leaves Bindle. <Link href={`/search?q=${encodeURIComponent(topicList[0]?.term ?? '')}&range=${window}`}>Search runs</Link> to read what users wrote.
          </p>
        </section>
      ) : null}

      <section className="bindle-surface bindle-surface-flush" aria-labelledby="tools-h">
        <div className="section-title section-title-rich">
          <div className="section-title-copy">
            <h2 id="tools-h" className="h-icon">
              <LayersIcon />
              Tools
            </h2>
            <span className="sub">All agents · most failures first · {WINDOW_LABEL[window].toLowerCase()}</span>
          </div>
        </div>
        {!tools.ok ? (
          <div style={{ padding: 18 }}>
            <ApiErrorPanel error={tools.error} />
          </div>
        ) : tools.data.tools.length === 0 ? (
          <div className="empty">No tool calls in this period.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <AgentTable ariaLabel="Tool performance" className="mt-2">
              <Table.Header>
                  <Table.Column isRowHeader>Tool</Table.Column>
                  <Table.Column>Calls</Table.Column>
                  <Table.Column>Failed</Table.Column>
                  <Table.Column>
                    Bad arguments <Help>Failures whose error mentions invalid arguments, a missing parameter or schema validation: the model misread the tool.</Help>
                  </Table.Column>
                  <Table.Column>p50 / p95</Table.Column>
                  <Table.Column>
                    Result size <Help>Average and largest result. Large results are carried in every later prompt.</Help>
                  </Table.Column>
                  <Table.Column>Most common error</Table.Column>
              </Table.Header>
              <Table.Body>
                {tools.data.tools.map((t) => {
                  const flags = toolFlags(t);
                  return (
                    <Table.Row key={t.tool_name}>
                      <Table.Cell className="truncate">
                        {t.sample_trace_id ? (
                          <Link href={`/traces/${t.sample_trace_id}?step=${t.sample_step_id}`}>
                            <b>{t.tool_name}</b>
                          </Link>
                        ) : (
                          <b>{t.tool_name}</b>
                        )}
                        <div className="sub">
                          {t.framework ? `${t.framework} · ` : ''}
                          {formatCount(t.runs)} run{t.runs === 1 ? '' : 's'}
                          {flags.map((f) => (
                            <span key={f} className="badge badge-warn" style={{ marginLeft: 6 }}>
                              {f}
                            </span>
                          ))}
                        </div>
                      </Table.Cell>
                      <Table.Cell>{formatCount(t.calls)}</Table.Cell>
                      <Table.Cell>{t.failures ? `${formatCount(t.failures)} (${formatPercent(t.failures / t.calls)})` : '0'}</Table.Cell>
                      <Table.Cell>{formatCount(t.argument_errors)}</Table.Cell>
                      <Table.Cell>
                        {formatDuration(t.p50_ms)} / {formatDuration(t.p95_ms)}
                      </Table.Cell>
                      <Table.Cell>{t.max_output_bytes ? `${fmtBytes(Math.round(t.avg_output_bytes))} / ${fmtBytes(t.max_output_bytes)}` : '–'}</Table.Cell>
                      <Table.Cell>{t.top_error ? <code style={{ fontSize: 12 }}>{t.top_error}</code> : <span className="sub">–</span>}</Table.Cell>
                    </Table.Row>
                  );
                })}
              </Table.Body>
            </AgentTable>
          </div>
        )}
        <p className="sub" style={{ padding: '8px 18px 14px', margin: 0 }}>
          Includes tools behind MCP servers and Amazon Bedrock AgentCore Gateway (through the CloudWatch span connector). Result sizes need content capture on.
        </p>
      </section>
      </div>
    </div>
  );
}
