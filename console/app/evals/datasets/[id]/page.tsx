import Link from 'next/link';
import { Card, Table } from '@heroui/react';
import { Breadcrumbs } from '@heroui/react';
import { notFound } from 'next/navigation';
import { LayersIcon } from '@/components/Icons';
import { ApiErrorPanel, settle } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { overall, passRate } from '@/lib/evals';
import { formatCost, formatCount, formatDuration, formatPercent, formatTime } from '@/lib/format';
import { DatasetItemsDataTable } from '@/components/DataTables';
import { ConsoleTable } from '@/components/ConsoleTable';
import { AddRunsForm, DatasetButtons } from '../../Forms';
import { PageHeader } from '@/components/PageHeader';
import { EvalsNav } from '@/components/EvalsNav';

export const dynamic = 'force-dynamic';

export default async function DatasetPage({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  await requireSession(`/evals/datasets/${id}`);
  if (!/^ds_[0-9a-f]{20}$/.test(id)) notFound();
  const [me, ds, evs, calibration, ins] = await Promise.all([settle(api.me()), settle(api.dataset(id)), settle(api.datasetEvals(id)), settle(api.evaluatorCalibration(id)), settle(api.insights('30d'))]);
  if (!ds.ok && ds.error instanceof ApiError && ds.error.status === 404) notFound();
  const canDelete = me.ok && me.data.can_manage_keys;
  const agents = ins.ok ? ins.data.agents.map((a) => a.agent).filter(Boolean) : [];
  const latest = evs.ok ? evs.data.evals[0] : undefined;
  const failing = new Map<string, string[]>();
  for (const f of latest?.failures ?? []) failing.set(f.trace_id, [...(failing.get(f.trace_id) ?? []), `${f.scorer}: ${f.detail}`]);
  const failureMessages = Object.fromEntries(failing.entries());

  return (
    <div className="heroui-quality-route">
      <PageHeader
        icon={<LayersIcon />}
        eyebrow="Preserved evidence"
        title={ds.ok ? ds.data.dataset.name : 'Dataset'}
        breadcrumb={
          <Breadcrumbs>
            <Breadcrumbs.Item href="/evals">Evals</Breadcrumbs.Item>
            <Breadcrumbs.Item>Dataset</Breadcrumbs.Item>
          </Breadcrumbs>
        }
        description={ds.ok ? ds.data.dataset.description || 'A durable collection of runs used for checks, evidence, and release comparisons.' : undefined}
      />
      <EvalsNav current="/evals/datasets" />
      <div className="workspace-page">
      {!ds.ok ? (
        <ApiErrorPanel error={ds.error} />
      ) : (
        <>
          <Card className="stack dataset-controls-card" variant="default" style={{ marginBottom: 16 }}>
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <h2>Dataset controls</h2>
                <span className="sub">Run checks, compare versions, or manage this preserved evidence collection.</span>
              </div>
              <DatasetButtons datasetId={id} status={ds.data.dataset.status} canDelete={canDelete} />
            </div>
            {ds.data.dataset.source_incident_id ? (
              <div className="notice" role="note">
                <span aria-hidden="true">↗</span>
                <div>
                  <strong>Evidence provenance</strong>
                  <div className="sub">
                    Created from <Link href="/alerts">alert incident</Link>
                    {ds.data.dataset.source_label ? ` · ${ds.data.dataset.source_label}` : ''}.
                    {' '}The source incident and original traces remain unchanged.
                  </div>
                </div>
              </div>
            ) : null}
            {latest ? (
              <div>
                <div className="sub" style={{ marginBottom: 6 }}>
                  Last run {formatTime(latest.created_at)} on {formatCount(latest.items)} runs:{' '}
                  <b>{overall(latest.tallies) === null ? 'nothing graded' : `${formatPercent(overall(latest.tallies)!)} passed`}</b>
                </div>
                <ConsoleTable ariaLabel="Dataset check results" className="quality-table">
                  <Table.Header>
                    <Table.Column isRowHeader>Check</Table.Column>
                    <Table.Column className="num">Passed</Table.Column>
                    <Table.Column className="num">Failed</Table.Column>
                    <Table.Column className="num">Skipped</Table.Column>
                    <Table.Column className="num">Pass rate</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {latest.tallies.map((t) => (
                      <Table.Row key={t.scorer_id} id={t.scorer_id}>
                        <Table.Cell>{t.name}</Table.Cell>
                        <Table.Cell className="num">{formatCount(t.passed)}</Table.Cell>
                        <Table.Cell className="num">{t.failed ? <span className="badge badge-failed">{formatCount(t.failed)}</span> : '0'}</Table.Cell>
                        <Table.Cell className="num">{formatCount(t.skipped)}</Table.Cell>
                        <Table.Cell className="num">{passRate(t) === null ? '–' : formatPercent(passRate(t)!)}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </ConsoleTable>
                <p className="sub" style={{ margin: '6px 0 0' }}>
                  Skipped: the check couldn&apos;t apply, for example no output was captured or a model had no known price.
                </p>
              </div>
            ) : (
              <div className="sub">Checks haven&apos;t been run on this dataset yet.</div>
            )}
          </Card>

          {calibration?.ok ? (
            <Card className="dataset-calibration-card" variant="default" style={{ marginBottom: 16 }} aria-labelledby="calibration-heading">
              <div className="section-title">
                <div>
                  <h2 id="calibration-heading">Evaluator calibration</h2>
                  <p className="sub">Agreement between independent evaluators on the same subject and dimension. This is a diagnostic, not a correctness verdict.</p>
                </div>
                <span className={`badge ${calibration.data.calibration.agreement_known ? 'badge-ok' : ''}`}>
                  {calibration.data.calibration.agreement_known ? `${formatPercent(calibration.data.calibration.agreement_rate)} agreement` : 'Not enough overlap'}
                </span>
              </div>
              <div className="metric-grid">
                <div><span className="sub">Evaluators</span><b>{formatCount(calibration.data.calibration.evaluators)}</b></div>
                <div><span className="sub">Subjects compared</span><b>{formatCount(calibration.data.calibration.subjects)}</b></div>
                <div><span className="sub">Pair comparisons</span><b>{formatCount(calibration.data.calibration.comparisons)}</b></div>
                <div><span className="sub">Mean score delta</span><b>{calibration.data.calibration.score_comparisons ? formatPercent(calibration.data.calibration.mean_score_delta) : 'No score overlap'}</b></div>
              </div>
            </Card>
          ) : null}

          <Card className="bindle-card-flush dataset-runs-card" variant="default" aria-labelledby="items-h">
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <h2 id="items-h">Runs ({formatCount(ds.data.items.length)})</h2>
                <span className="sub">Up to 500 preserved runs.</span>
              </div>
              <div className="section-title-actions">
                {ds.data.items.length > 0 ? <AddRunsForm datasetId={id} agents={agents} placement="header" /> : null}
              </div>
            </div>
            {ds.data.items.length === 0 ? <AddRunsForm datasetId={id} agents={agents} empty /> : null}
            {ds.data.items.length === 0 ? (
              null
            ) : (
              <DatasetItemsDataTable datasetId={id} items={ds.data.items} failureMessages={failureMessages} />
            )}
          </Card>
        </>
      )}
      </div>
    </div>
  );
}
