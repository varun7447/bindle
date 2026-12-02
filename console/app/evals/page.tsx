import Link from 'next/link';
import { Card } from '@heroui/react';
import { CheckCircleIcon, LayersIcon } from '@/components/Icons';
import { ApiErrorPanel, Help, settle } from '@/components/ui';
import { RouteButton } from '@/components/RouteButton';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { describeScorer, overall } from '@/lib/evals';
import { formatCount, formatPercent, formatRelative } from '@/lib/format';
import { NewDatasetForm } from './Forms';
import { PageHeader } from '@/components/PageHeader';
import { EvalsNav } from '@/components/EvalsNav';
import { ChecksHeaderActions, ChecksWorkspace } from './ChecksWorkspace';

export const dynamic = 'force-dynamic';

export default async function EvalsPage() {
  await requireSession('/evals');
  const [me, scorers, datasets, ins] = await Promise.all([settle(api.me()), settle(api.scorers()), settle(api.datasets()), settle(api.insights('30d'))]);
  const canEdit = me.ok && me.data.can_manage_keys;
  const agents = ins.ok ? ins.data.agents.map((a) => a.agent).filter(Boolean) : [];
  const now = Date.now();

  return (
    <div className="heroui-quality-route">
      <PageHeader
        icon={<CheckCircleIcon />}
        eyebrow="Evals"
        title="Evals"
        description="Checks, datasets, and release comparisons for your agents."
      />
      <EvalsNav current="/evals" />

      <div className="workspace-page heroui-quality-page">
        <Card className="next-action-rail heroui-quality-card" variant="secondary" aria-label="Evaluation workflow">
          <div>
            <span className="eyebrow">Next best action</span>
            <strong>Turn a known failure into a release signal.</strong>
            <span className="sub">Keep the evidence, define what good means, then compare versions before shipping.</span>
          </div>
          <div className="next-action-links">
            <RouteButton href="/evals/datasets" variant="primary" size="sm" className="quality-action-button">Datasets</RouteButton>
            <RouteButton href="#checks-h" variant="secondary" size="sm" className="quality-action-button">Checks</RouteButton>
            <RouteButton href="/evals/experiments" variant="secondary" size="sm" className="quality-action-button">Compare</RouteButton>
          </div>
        </Card>

        <Card className="quality-section-card" variant="default">
          <section aria-labelledby="checks-h">
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <h2 id="checks-h" className="h-icon">
                  <CheckCircleIcon />
                  Checks
                  <Help>Deterministic checks grade preserved runs without calling a model. Use them to define the pass/fail contract for a release.</Help>
                </h2>
                <span className="sub">
                  {scorers.ok ? `${scorers.data.scorers.length} configured` : 'Configuration unavailable'}
                </span>
              </div>
              <ChecksHeaderActions agents={agents} canEdit={canEdit} />
            </div>
            {!scorers.ok ? (
              <div style={{ padding: 18 }}>
                <ApiErrorPanel error={scorers.error} />
              </div>
            ) : scorers.data.scorers.length === 0 ? (
              <ChecksWorkspace scorers={[]} agents={agents} canEdit={canEdit} />
            ) : (
              <ChecksWorkspace scorers={scorers.data.scorers} agents={agents} canEdit={canEdit} />
            )}
            {!canEdit ? <p className="sub" style={{ padding: '8px 18px 14px', margin: 0 }}>Only owners and admins can change checks.</p> : null}
            <p className="sub" style={{ padding: '0 18px 14px', margin: 0 }}>
              Model-graded scores (an LLM judge with your rubric) run in your own environment: export a dataset, grade each line, and send the result with{' '}
              <code>bindle.score(&quot;helpful&quot;, 0.8, trace_id=line[&quot;trace_id&quot;])</code>. Bindle never holds your model keys.
            </p>
            <p id="release-gate" className="sub" style={{ padding: '0 18px 14px', margin: 0 }}>
              <b>Release gate:</b>{' '}
              Before a release: <code>bindle eval --dataset ds.jsonl --checks bindle-checks.json --agent my_app:answer --max-drop 0.05</code> runs your agent on a
              dataset in CI and fails the build if the pass rate drops (example workflow in <code>examples/ci/</code>).
            </p>
          </section>
        </Card>

        <Card className="quality-section-card" variant="default">
          <section aria-labelledby="datasets-h">
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <h2 id="datasets-h" className="h-icon">
                  <LayersIcon />
                  Datasets
                  <Help>A durable copy of selected runs. Datasets survive trace retention and become the evidence used for evals and version comparisons.</Help>
                </h2>
                <span className="sub">Copies of runs, kept after trace retention.</span>
              </div>
              {canEdit && datasets.ok && datasets.data.datasets.length > 0 ? <NewDatasetForm placement="header" /> : null}
            </div>
            {!datasets.ok ? (
              <div style={{ padding: 18 }}>
                <ApiErrorPanel error={datasets.error} />
              </div>
            ) : datasets.data.datasets.length === 0 ? (
              canEdit ? <NewDatasetForm empty /> : <div className="empty">No datasets yet. Only owners and admins can create datasets.</div>
            ) : (
              <>
                <table style={{ marginTop: 8 }}>
                  <thead>
                    <tr>
                      <th style={{ paddingLeft: 18 }}>Dataset</th>
                      <th className="num">Runs</th>
                      <th className="num">Last result</th>
                      <th style={{ paddingRight: 18 }}>Last checked</th>
                    </tr>
                  </thead>
                  <tbody>
                    {datasets.data.datasets.map((d) => {
                      const rate = d.last_eval ? overall(d.last_eval.tallies) : null;
                      return (
                        <tr key={d.id}>
                          <td style={{ paddingLeft: 18 }}>
                            <Link href={`/evals/datasets/${d.id}`}>
                              <b>{d.name}</b>
                            </Link>
                            {d.description ? <div className="sub">{d.description}</div> : null}
                          </td>
                          <td className="num">{formatCount(d.items)}</td>
                          <td className="num">{rate === null ? '–' : `${formatPercent(rate)} passed`}</td>
                          <td style={{ paddingRight: 18 }}>{d.last_eval ? formatRelative(d.last_eval.created_at, now) : <span className="sub">never</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}
          </section>
        </Card>
      </div>
    </div>
  );
}
