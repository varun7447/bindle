import Link from 'next/link';
import { Card } from '@heroui/react';
import { ExperimentsDataTable } from '@/components/DataTables';
import { ChartIcon } from '@/components/Icons';
import { RouteButton } from '@/components/RouteButton';
import { ApiErrorPanel, Help, settle } from '@/components/ui';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatCount } from '@/lib/format';
import { AddRunsForm } from '../Forms';
import { ExperimentForm } from './ExperimentForm';
import { PageHeader } from '@/components/PageHeader';
import { EvalsNav } from '@/components/EvalsNav';

export const dynamic = 'force-dynamic';

export default async function ExperimentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession('/evals/experiments');
  const sp = await searchParams;
  const selected = typeof sp.dataset === 'string' ? sp.dataset : '';
  const [datasets, insights] = await Promise.all([settle(api.datasets()), settle(api.insights('30d'))]);
  const dataset = selected && datasets.ok ? datasets.data.datasets.find((d) => d.id === selected) : datasets.ok ? datasets.data.datasets[0] : undefined;
  const [detail, experiments] = dataset ? await Promise.all([settle(api.dataset(dataset.id)), settle(api.experiments(dataset.id))]) : [undefined, undefined];
  const versions = detail?.ok ? [...new Set(detail.data.items.map((item) => item.version))] : [];
  const agents = insights.ok ? insights.data.agents.map((agent) => agent.agent).filter(Boolean) : [];
  const selectedId = dataset?.id ?? '';
  const decisionCounts = experiments?.ok
    ? experiments.data.experiments.reduce(
        (counts, experiment) => {
          counts[experiment.decision] = (counts[experiment.decision] ?? 0) + 1;
          return counts;
        },
        {} as Record<string, number>,
      )
    : {};

  return (
    <div className="heroui-quality-route">
      <PageHeader
        icon={<ChartIcon />}
        eyebrow="Evals"
        title="Experiment room"
        description="Compare versions on the same preserved evidence before release."
      />
      <EvalsNav current="/evals/experiments" />

      <div className="workspace-page">
      <Card className="bindle-card-flush experiment-evidence-card" variant="default" aria-labelledby="datasets-h">
        <div className="section-title section-title-rich">
          <div className="section-title-copy">
            <div className="eyebrow">Step 1 · Evidence</div>
            <h2 id="datasets-h">Choose a dataset <Help>The same preserved evidence is used for both versions, so the comparison measures a real change rather than a different sample.</Help></h2>
            <span className="sub">Select the preserved evidence set used for the comparison.</span>
          </div>
          <RouteButton href="/evals" variant="secondary" size="sm">Checks</RouteButton>
        </div>
        {!datasets.ok ? <div style={{ padding: 18 }}><ApiErrorPanel error={datasets.error} /></div> : datasets.data.datasets.length === 0 ? (
          <div className="empty">Create a dataset before comparing versions.</div>
        ) : (
          <nav className="chips experiment-evidence-chips" aria-label="Datasets">
            {datasets.data.datasets.map((d) => (
              <Link key={d.id} href={`/evals/experiments?dataset=${d.id}`} className="chip" aria-current={d.id === selectedId ? 'true' : undefined}>
                {d.name} · {formatCount(d.items)}
              </Link>
            ))}
          </nav>
        )}
      </Card>

      {dataset ? (
        <>
          <section className="experiment-brief" aria-label="Experiment summary">
            <div>
              <span className="eyebrow">Selected evidence</span>
              <strong>{dataset.name}</strong>
              <span className="sub">{formatCount(dataset.items)} preserved run{dataset.items === 1 ? '' : 's'} · same evidence for both versions</span>
            </div>
            <div>
              <span className="eyebrow">Available versions</span>
              <strong>{versions.length}</strong>
              <span className="sub">{versions.length >= 2 ? 'ready to compare' : 'need at least two'}</span>
            </div>
            <div>
              <span className="eyebrow">Decision rule</span>
              <strong>Explicit gate</strong>
              <span className="sub">No inferred approval</span>
            </div>
          </section>

          <Card className="experiment-builder" variant="default" style={{ marginBottom: 16 }} aria-labelledby="run-h">
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <div className="eyebrow">Step 2 · Compare</div>
                <h2 id="run-h">Configure the release comparison <Help>The gate compares pass rate, cost and duration against explicit tolerances. It never infers approval from a single metric.</Help></h2>
                <p className="sub">Choose the baseline and candidate, then set the maximum regression you will accept.</p>
              </div>
              <div className="section-title-actions">
                <RouteButton href={`/evals/datasets/${dataset.id}`} variant="secondary" size="sm">Dataset</RouteButton>
                <AddRunsForm datasetId={dataset.id} agents={agents} placement="button" buttonLabel="Add another version" />
                {versions.length >= 2 ? <ExperimentForm datasetId={dataset.id} versions={versions} placement="header" /> : null}
              </div>
            </div>
            {detail && !detail.ok ? <ApiErrorPanel error={detail.error} /> : versions.length < 2 ? (
              <div className="experiment-blocked">
                <strong>Comparison is not ready yet.</strong>
                <span className="sub">This dataset needs runs from at least two versions before it can be compared.</span>
              </div>
            ) : (
              <>
                <div className="experiment-builder-grid">
                  <div className="experiment-builder-copy">
                    <span className="eyebrow">Release gate</span>
                    <strong>What counts as safe?</strong>
                    <p className="sub">The candidate must stay within every tolerance. Both versions need at least five runs for an approval decision.</p>
                    <div className="gate-preview">
                      <span><b>5 pts</b> pass-rate drop</span>
                      <span><b>10%</b> cost increase</span>
                      <span><b>20%</b> duration increase</span>
                    </div>
                  </div>
                </div>
              </>
            )}
          </Card>

          <Card className="bindle-card-flush experiment-history-card" variant="default" aria-labelledby="history-h">
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <div className="eyebrow">Step 3 · Audit</div>
                <h2 id="history-h">Recent decisions <Help>Each decision keeps the compared versions, thresholds and evidence hash so a release decision can be audited later.</Help></h2>
                <span className="sub">Stored with an evidence hash.</span>
              </div>
            </div>
            {experiments?.ok && experiments.data.experiments.length > 0 ? (
              <div className="experiment-history-summary" aria-label="Decision summary">
                <span><b>{decisionCounts.approved ?? 0}</b> approved</span>
                <span><b>{decisionCounts.blocked ?? 0}</b> blocked</span>
                <span><b>{decisionCounts.inconclusive ?? 0}</b> inconclusive</span>
              </div>
            ) : null}
            {experiments && !experiments.ok ? (
              <div className="experiment-history-error" role="alert">
                <div>
                  <strong>Decision history is temporarily unavailable.</strong>
                  <span className="sub">The comparison workspace is still available. Retry to load the stored release decisions.</span>
                </div>
                <RouteButton variant="secondary" size="sm" href={`/evals/experiments?dataset=${encodeURIComponent(selectedId)}`}>
                  Retry
                </RouteButton>
              </div>
            ) : !experiments || experiments.data.experiments.length === 0 ? (
              <div className="empty">No experiments recorded for this dataset.</div>
            ) : (
              <ExperimentsDataTable experiments={experiments.data.experiments} now={Date.now()} />
            )}
          </Card>
        </>
      ) : null}
      </div>
    </div>
  );
}
