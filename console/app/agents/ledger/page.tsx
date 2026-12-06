import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button, Table } from '@heroui/react';
import { BotIcon, DownloadIcon, LayersIcon } from '@/components/Icons';
import { ApiErrorPanel, Help, settle } from '@/components/ui';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatCount } from '@/lib/format';
import { one } from '@/lib/ids';
import { LEDGER_DAYS, asLedgerDays, entryCost, ledgerSentence, shortHash, summaryHref, utcDay, utcStamp } from '@/lib/ledger';
import { AgentTabs } from '../AgentTabs';
import { AgentScope } from '../AgentScope';
import { PageHeader } from '@/components/PageHeader';
import { AgentTable } from '../AgentTable';
import { LedgerDatePicker } from './LedgerDatePicker';

export const dynamic = 'force-dynamic';

const ICON = { good: '✓', critical: '✕', empty: '–' } as const;
const LEDGER_PAGE_SIZE = 25;

export default async function LedgerPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession('/agents/ledger');
  const sp = await searchParams;
  const features = await settle(api.features());
  if (!features.ok || !features.data.features.includes('ledger')) notFound();

  const days = asLedgerDays(one(sp.days));
  const before = Number(one(sp.before)) || undefined;
  const ins = await settle(api.insights('30d'));
  const agents = ins.ok ? ins.data.agents.map((a) => a.agent) : [];
  const requested = one(sp.agent);
  const agent = requested ?? agents[0];
  const choices = agent !== undefined && !agents.includes(agent) ? [agent, ...agents] : agents;

  const [list, check] =
    agent !== undefined
      ? await Promise.all([settle(api.ledger(agent, days, before, LEDGER_PAGE_SIZE)), settle(api.ledgerVerify(agent, days))])
      : [undefined, undefined];
  const head = check?.ok ? ledgerSentence(check.data.result, days) : null;
  const q = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(o)) if (v !== undefined && !(k === 'days' && v === '30')) p.set(k, v);
    const s = p.toString();
    return s ? `/agents/ledger?${s}` : '/agents/ledger';
  };
  const recentDays = [1, 2, 3, 4, 5, 6, 7].map((n) => utcDay(n));

  return (
    <div className="operations-page">
      <PageHeader
        icon={<BotIcon />}
        eyebrow="Governance"
        title="Agents"
        description="Ledger · a tamper-evident record of what each agent saw, decided, called and cost"
        meta={
          <div className="seg" role="group" aria-label="Period">
            {LEDGER_DAYS.map((d) => (
              <Link key={d} href={q({ agent, days: String(d) })} aria-current={d === days ? 'true' : undefined}>
                {d === 1 ? 'Today' : `${d}d`}
              </Link>
            ))}
          </div>
        }
      />

      <AgentTabs agent={agent} current="ledger" learning={features.data.features.includes('learning_loop')} />

      <AgentScope
        agents={choices}
        agent={agent}
        hrefForAgent={(name) => q({ agent: name, days: String(days) })}
        description="Ledger entries and integrity checks below are scoped to this agent."
      />

      {agent === undefined ? (
        <section className="bindle-surface">
          <div className="empty">No agents have sent runs in the last 30 days.</div>
        </section>
      ) : (
        <>
          {check && !check.ok ? <ApiErrorPanel error={check.error} /> : null}
          {head ? (
            <div className={`banner banner-${head.tone}`} role="status">
              <span className="banner-icon" aria-hidden="true">
                {ICON[head.tone]}
              </span>
              <div>
                <div className="banner-title">{head.title}</div>
                <div className="banner-detail">{head.detail}</div>
              </div>
            </div>
          ) : null}

          <section className="bindle-surface" style={{ marginBottom: 16 }} aria-labelledby="summary-h">
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <h2 id="summary-h" className="h-icon">
                  Daily summary{' '}
                  <Help>
                    A plain-English account of one UTC day: what the agent did, what failed, what it cost and any security signals, with that day&apos;s first and last hash.
                    Computed from the ledger, so it can be used as audit evidence.
                  </Help>
                </h2>
                <span className="sub">Download an audit summary for a UTC day.</span>
              </div>
              <form className="ledger-summary-form" action="/console-api/agents/ledger/summary" method="get">
                <input type="hidden" name="agent" value={agent} />
                <LedgerDatePicker defaultValue={recentDays[0]!} />
                <Button type="submit" variant="secondary" size="sm" className="agent-action-button">
                  <DownloadIcon />
                  Download summary
                </Button>
              </form>
            </div>
            <div className="chips" aria-label="Download a day">
              {recentDays.map((d) => (
                <a key={d} className="chip" href={summaryHref(agent, d)} download>
                  {d}
                </a>
              ))}
            </div>
          </section>

          <section className="bindle-surface bindle-surface-flush" aria-labelledby="entries-h">
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <h2 id="entries-h" className="h-icon">
                  <LayersIcon />
                  Entries
                </h2>
                <span className="sub">Tamper-evident activity for this agent.</span>
              </div>
            </div>
            {list && !list.ok ? (
              <div style={{ padding: 18 }}>
                <ApiErrorPanel error={list.error} />
              </div>
            ) : list?.ok && list.data.entries.length === 0 ? (
              <div className="empty">No entries in this period.</div>
            ) : list?.ok ? (
              <>
                <div className="ledger-table-viewport">
                  <AgentTable ariaLabel="Ledger entries">
                  <Table.Header>
                      <Table.Column isRowHeader>
                        #
                      </Table.Column>
                      <Table.Column>When</Table.Column>
                      <Table.Column>Step</Table.Column>
                      <Table.Column>Outcome</Table.Column>
                      <Table.Column>Tokens</Table.Column>
                      <Table.Column>Cost</Table.Column>
                      <Table.Column>Signals</Table.Column>
                      <Table.Column>
                        Hash <Help>SHA-256 of this entry and the hash of the one before it. Changing any entry changes every hash after it.</Help>
                      </Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {list.data.entries.map((e) => (
                      <Table.Row key={e.seq}>
                        <Table.Cell className="mono">
                          {formatCount(e.seq)}
                        </Table.Cell>
                        <Table.Cell>{utcStamp(e.at)}</Table.Cell>
                        <Table.Cell>
                          {e.trace_id ? (
                            <Link href={`/traces/${e.trace_id}${e.step_id ? `?step=${e.step_id}` : ''}`}>{e.step_name || e.kind}</Link>
                          ) : (
                            e.step_name || e.kind
                          )}
                          <div className="sub">
                            {e.step_type?.replace('_', ' ')}
                            {e.tool_name && e.tool_name !== e.step_name ? ` · ${e.tool_name}` : ''}
                          </div>
                        </Table.Cell>
                        <Table.Cell>
                          {e.status === 'failure' ? (
                            <>
                              <span className="badge badge-failed">✕ Failed</span>
                              {e.error_class ? <div className="sub">{e.error_class}</div> : null}
                            </>
                          ) : e.status === 'success' ? (
                            <span className="badge badge-ok">✓ OK</span>
                          ) : (
                            <span className="sub">—</span>
                          )}
                        </Table.Cell>
                        <Table.Cell>{e.input_tokens + e.output_tokens > 0 ? formatCount(e.input_tokens + e.output_tokens) : '—'}</Table.Cell>
                        <Table.Cell>{entryCost(e)}</Table.Cell>
                        <Table.Cell>
                          {e.security_flags?.length ? (
                            e.security_flags.map((f) => (
                              <span key={f} className="badge badge-warn" style={{ marginRight: 4 }}>
                                ! {f.replace(/_/g, ' ')}
                              </span>
                            ))
                          ) : (
                            <span className="sub">—</span>
                          )}
                        </Table.Cell>
                        <Table.Cell className="mono">
                          <span title={e.hash}>{shortHash(e.hash)}</span>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                  </AgentTable>
                </div>
                {before || list.data.next_before_seq ? (
                  <div className="data-grid-collection-footer ledger-pagination">
                    <nav className="pagination" aria-label="Ledger pages">
                      {before ? (
                        <Link className="pagination-button" href={q({ agent, days: String(days) })}>
                          Latest
                        </Link>
                      ) : null}
                      {list.data.next_before_seq ? (
                        <Link
                          className="pagination-button"
                          href={q({ agent, days: String(days), before: String(list.data.next_before_seq) })}
                        >
                          Older entries
                        </Link>
                      ) : null}
                    </nav>
                  </div>
                ) : null}
              </>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}
