import Link from 'next/link';
import { Card, Table } from '@heroui/react';
import { buttonVariants } from '@heroui/styles';
import { RunsChart } from '@/components/RunsChart';
import { ActivityIcon, AlertIcon, BotIcon, ChartIcon, ClockIcon, CoinIcon, HomeIcon, LayersIcon } from '@/components/Icons';
import { ApiErrorPanel, Help, Severity, Tile, settle } from '@/components/ui';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { fillSeries } from '@/lib/chart';
import { formatCost, formatCount, formatDuration, formatPercent, formatRelative, formatTime } from '@/lib/format';
import { WINDOWS, asWindow, one } from '@/lib/ids';
import { agentLabel, attentionItems, delta, headline } from '@/lib/insights';
import { securityItems } from '@/lib/security';
import { driftItems } from '@/lib/passports';
import { lessonItems } from '@/lib/learning';
import { rollbackItems } from '@/lib/shipping';
import type { Insights } from '@/lib/types';
import { PageHeader } from '@/components/PageHeader';
import { RouteButton } from '@/components/RouteButton';

const WINDOW_LABEL = { '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' } as const;
const PREVIOUS = { '24h': 'previous 24h', '7d': 'previous 7 days', '30d': 'previous 30 days' } as const;
const BANNER_ICON = { good: '✓', warning: '!', critical: '✕', empty: '·' } as const;

const EMPTY_INSIGHTS: Insights = { agents: [], issues: [], previous: { runs: 0, failed_runs: 0, cost_usd: 0, p95_run_ms: 0 } };

export const dynamic = 'force-dynamic';

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession('/');
  const window = asWindow(one((await searchParams).window));
  const [ov, ins, loops, econ, sec, drift, lessons, rollbacks] = await Promise.all([
    settle(api.overview(window)),
    settle(api.insights(window)),
    settle(api.alerts('1h')),
    settle(api.economics(window)),
    settle(api.security(window)),
    // 404 unless the workspace has the passports feature.
    settle(api.passportDrift(window)),
    // 404 unless the workspace has the learning_loop feature.
    settle(api.lessons()),
    settle(api.skillRollbacks()),
  ]);
  const now = Date.now();

  if (!ov.ok) {
    return (
      <div className="operations-page">
        <Head window={window} />
        <ApiErrorPanel error={ov.error} />
      </div>
    );
  }
  const o = ov.data;
  const insights = ins.ok ? ins.data : EMPTY_INSIGHTS;
  const security = sec.ok ? securityItems(sec.data.signals, sec.data.explanations) : [];
  if (drift.ok) security.push(...driftItems(drift.data));
  if (lessons.ok) security.push(...lessonItems(lessons.data.lessons));
  if (rollbacks.ok) security.push(...rollbackItems(rollbacks.data.rollbacks));
  const items = attentionItems(o, insights, loops.ok ? loops.data.alerts : [], window, econ.ok ? econ.data.agents : [], security);
  const head = headline(o, insights, items, WINDOW_LABEL[window]);
  const prev = insights.previous;
  const prevRate = prev.runs ? prev.failed_runs / prev.runs : 0;
  const vs = PREVIOUS[window];
  const hasRuns = o.runs > 0;

  return (
    <div className="operations-page">
      <Head window={window} />
      {!hasRuns ? (
        <Card className="home-get-started-card" variant="default" aria-labelledby="get-started-h">
          <div className="home-get-started-copy">
            <div className="eyebrow">Get started</div>
            <h2 id="get-started-h">Turn the first trace into useful signal.</h2>
            <p>Connect one agent, send a run, then use the same evidence to investigate failures and compare versions.</p>
          </div>
          <div className="home-get-started-steps" aria-label="Getting started steps">
            <div><span>1</span><strong>Connect an agent</strong></div>
            <div><span>2</span><strong>Send a trace</strong></div>
            <div><span>3</span><strong>Review the evidence</strong></div>
          </div>
          <RouteButton href="/settings/connect" variant="primary">
            <BotIcon />
            Connect agent
          </RouteButton>
        </Card>
      ) : null}
      <Card className={`home-status-card banner banner-${head.tone}`} variant="default" aria-live="polite">
        <span className="banner-icon" aria-hidden="true">
          {BANNER_ICON[head.tone]}
        </span>
        <div>
          <div className="banner-title">{head.title}</div>
          <div className="banner-detail">{head.detail}</div>
        </div>
      </Card>

      <Card className="home-attention-card bindle-card-flush" variant="default" aria-labelledby="attention-h">
        <div className="section-title">
          <h2 id="attention-h" className="h-icon"><AlertIcon />Needs attention</h2>
          <span className="sub">{hasRuns ? `Most severe first · ${WINDOW_LABEL[window].toLowerCase()}` : 'Waiting for the first run'}</span>
        </div>
        {!ins.ok ? (
          <div style={{ padding: 18 }}>
            <ApiErrorPanel error={ins.error} />
          </div>
        ) : !hasRuns ? (
          <div className="home-empty-state home-empty-state-compact">
            <strong>No issues to review yet</strong>
            <span>Once an agent sends a trace, failures, loops and slow runs will appear here.</span>
          </div>
        ) : items.length === 0 ? (
          <div className="all-clear">
            <span className="badge badge-ok">✓ OK</span> No failing steps, struggling agents or loops. Nice.
          </div>
        ) : (
          <ul className="attention">
            {items.slice(0, 12).map((it) => (
              <li key={it.key}>
                <Severity level={it.severity} />
                <div>
                  <div className="a-title">{it.title}</div>
                  <div className="a-detail">{it.detail}</div>
                  {it.variants ? (
                    <ul className="a-variants" aria-label="Distinct errors">
                      {it.variants.map((v) => (
                        <li key={v.text}>
                          <Link href={v.href}>
                            <code>{v.text}</code>
                          </Link>
                          <span className="sub"> ×{formatCount(v.count)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div className="a-cta">
                  <RouteButton href={it.href} variant="secondary" size="sm">
                    <AlertIcon />
                    {it.cta}
                  </RouteButton>
                  {it.secondary ? (
                    <RouteButton href={it.secondary.href} variant="secondary" size="sm">
                      <LayersIcon />
                      {it.secondary.label}
                    </RouteButton>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <section className="tiles" aria-label="Key metrics">
        <Tile
          label="Runs"
          icon={<ActivityIcon />}
          help="A run is one end-to-end execution of an agent: one trace, made of steps (LLM calls, tool calls, …)."
          value={hasRuns ? formatCount(o.runs) : '—'}
          delta={hasRuns ? delta(o.runs, prev.runs) : undefined}
          vs={hasRuns ? vs : undefined}
          note={hasRuns ? undefined : 'Connect an agent to start collecting runs'}
        />
        <Tile
          label="Failure rate"
          icon={<AlertIcon />}
          help="Share of runs where any step failed or the run itself ended in an error."
          value={hasRuns ? formatPercent(o.run_failure_rate) : '—'}
          delta={hasRuns ? delta(o.run_failure_rate, prevRate, { higherIsBetter: false, percentPoints: true }) : undefined}
          vs={hasRuns ? vs : undefined}
          note={hasRuns ? `${formatCount(o.failed_runs)} failed runs` : 'No completed runs yet'}
        />
        <Tile
          label="p95 duration"
          icon={<ClockIcon />}
          help="95% of runs finished faster than this. Shows the slow tail better than an average."
          value={hasRuns ? formatDuration(o.p95_run_ms) : '—'}
          delta={hasRuns ? delta(o.p95_run_ms, prev.p95_run_ms, { higherIsBetter: false }) : undefined}
          vs={hasRuns ? vs : undefined}
          note={hasRuns ? `Median ${formatDuration(o.p50_run_ms)}` : 'No latency data yet'}
        />
        <Tile
          label="Cost"
          icon={<CoinIcon />}
          help="Model spend from known list prices. Models without a known price are counted as unknown, never guessed."
          value={hasRuns ? formatCost(o.cost_usd, o.cost_partial) : '—'}
          delta={hasRuns && !(o.cost_partial && o.cost_usd === 0) ? delta(o.cost_usd, prev.cost_usd, { higherIsBetter: false }) : undefined}
          vs={hasRuns ? vs : undefined}
          note={hasRuns ? `${formatCount(o.input_tokens + o.output_tokens)} tokens` : 'Pricing appears after the first run'}
        />
      </section>

      <div className="grid-2 home-content-grid">
        <Card className="home-content-card" variant="default" aria-labelledby="runs-chart">
          <div className="section-title">
            <h2 id="runs-chart" className="h-icon"><ChartIcon />Runs over time</h2>
            <RouteButton href="/runs?status=failed" variant="secondary" size="sm">
              <AlertIcon />
              Failed runs
            </RouteButton>
          </div>
          {hasRuns ? (
            <RunsChart buckets={fillSeries(o.series, o.from, o.to, o.bucket_seconds)} bucketSeconds={o.bucket_seconds} />
          ) : (
            <div className="home-empty-state">
              <ChartIcon />
              <strong>No run history yet</strong>
              <span>Connect an agent and this chart will show volume and failures across the selected window.</span>
            </div>
          )}
        </Card>

        <Card className="home-content-card bindle-card-flush" variant="default" aria-labelledby="agents-h">
          <div className="section-title">
            <h2 id="agents-h" className="h-icon"><BotIcon />Agents</h2>
            <RouteButton href="/agents" variant="secondary" size="sm">
              <BotIcon />
              View agents
            </RouteButton>
          </div>
          {insights.agents.length === 0 ? (
            <div className="home-empty-state">
              <BotIcon />
              <strong>No agents connected</strong>
              <span>Connect an agent to see health, latency and failure rate by version.</span>
            </div>
          ) : (
            <Table className="home-agents-table" variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Agent performance">
                  <Table.Header>
                    <Table.Column isRowHeader>Agent</Table.Column>
                    <Table.Column className="text-right">Runs</Table.Column>
                    <Table.Column className="text-right">
                      <span className="inline-flex items-center justify-end gap-1">
                        Failed <Help>Share of this agent&apos;s runs that failed.</Help>
                      </span>
                    </Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {insights.agents.slice(0, 8).map((a) => {
                      const rate = a.runs ? a.failed_runs / a.runs : 0;
                      return (
                        <Table.Row key={a.agent || '(none)'}>
                          <Table.Cell className="truncate">
                            <Link href={`/runs?${new URLSearchParams({ ...(window === '24h' ? {} : { range: window }), ...(a.agent ? { agent: a.agent } : {}) })}`}>
                              {agentLabel(a.agent)}
                            </Link>
                            <div className="sub" title={formatTime(a.last_run_start)}>
                              Last run {formatRelative(a.last_run_start, now)} · p95 {formatDuration(a.p95_run_ms)}
                            </div>
                          </Table.Cell>
                          <Table.Cell className="text-right">{formatCount(a.runs)}</Table.Cell>
                          <Table.Cell className="text-right">
                            <span className="meter" title={`${a.failed_runs} of ${a.runs} runs failed`}>
                              <span className="meter-track" aria-hidden="true">
                                <span className="meter-fill" style={{ width: `${rate * 100}%` }} />
                              </span>
                              {formatPercent(rate)}
                            </span>
                          </Table.Cell>
                        </Table.Row>
                      );
                    })}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
          )}
        </Card>
      </div>
    </div>
  );
}

function Head({ window }: { window: keyof typeof WINDOW_LABEL }) {
  return (
    <PageHeader
      icon={<HomeIcon />}
      eyebrow="Workspace overview"
      title="Home"
      description={`${WINDOW_LABEL[window]} · times in UTC`}
      meta={
        <div className="home-time-controls" role="group" aria-label="Time range">
          {WINDOWS.map((w) => (
            <Link
              key={w}
              href={w === '24h' ? '/' : `/?window=${w}`}
              prefetch={false}
              className={buttonVariants({ variant: w === window ? 'primary' : 'secondary', size: 'sm' })}
              aria-current={w === window ? 'true' : undefined}
            >
              {w}
            </Link>
          ))}
        </div>
      }
    />
  );
}
