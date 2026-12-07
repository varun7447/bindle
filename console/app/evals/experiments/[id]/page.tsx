import Link from 'next/link';
import { Card } from '@heroui/react';
import { Breadcrumbs } from '@heroui/react';
import { RouteButton } from '@/components/RouteButton';
import { notFound } from 'next/navigation';
import { CheckCircleIcon } from '@/components/Icons';
import { ApiErrorPanel, settle } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatCost, formatCount, formatDuration, formatPercent, formatTime } from '@/lib/format';
import { ApprovalForm } from './ApprovalForm';
import { PageHeader } from '@/components/PageHeader';
import { EvalsNav } from '@/components/EvalsNav';

export const dynamic = 'force-dynamic';

function Metrics({ label, metrics }: { label: string; metrics: Awaited<ReturnType<typeof api.experiment>> extends infer T ? T extends { baseline: infer B } ? B : never : never }) {
  return (
    <div className="bindle-surface">
      <h2>{label} <span className="mono">{metrics.version || 'unversioned'}</span></h2>
      <div className="metric-grid">
        <div><span className="sub">Runs</span><b>{formatCount(metrics.runs)}</b></div>
        <div><span className="sub">Check pass rate</span><b>{formatPercent(metrics.pass_rate)}</b></div>
        <div><span className="sub">Failed runs</span><b>{formatPercent(metrics.failure_rate)}</b></div>
        <div><span className="sub">Cost / run</span><b>{formatCost(metrics.cost_per_run, !metrics.cost_known)}</b></div>
        <div><span className="sub">Duration</span><b>{formatDuration(metrics.duration_ms)}</b></div>
        <div><span className="sub">Graded results</span><b>{formatCount(metrics.graded)}</b></div>
        <div><span className="sub">Customer scores</span><b>{metrics.customer_scores ? `${formatPercent(metrics.customer_score_pass_rate)} pass` : 'No data'}</b></div>
        <div><span className="sub">Business outcomes</span><b>{metrics.outcome_runs ? `${formatPercent(metrics.outcome_success_rate)} success` : 'No data'}</b></div>
        <div><span className="sub">Contract drift</span><b>{metrics.contract_drift_runs ? formatCount(metrics.contract_drift_runs) : 'None observed'}</b></div>
      </div>
    </div>
  );
}

export default async function ExperimentPage({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  await requireSession(`/evals/experiments/${id}`);
  if (!/^ex_[0-9a-f]{20}$/.test(id)) notFound();
  const exp = await settle(api.experiment(id));
  if (!exp.ok && exp.error instanceof ApiError && exp.error.status === 404) notFound();
  const attestation = exp.ok ? await settle(api.experimentAttestation(id)) : undefined;

  return (
    <div className="heroui-quality-route">
      <PageHeader
        icon={<CheckCircleIcon />}
        eyebrow="Release confidence"
        title="Release decision"
        breadcrumb={
          <Breadcrumbs>
            <Breadcrumbs.Item href="/evals">Evals</Breadcrumbs.Item>
            <Breadcrumbs.Item href="/evals/experiments">Experiment room</Breadcrumbs.Item>
            <Breadcrumbs.Item>Decision</Breadcrumbs.Item>
          </Breadcrumbs>
        }
        description={exp.ok ? <>Dataset revision {exp.data.dataset_revision} · recorded {formatTime(exp.data.created_at)} · evidence hash <code>{exp.data.evidence_sha256.slice(0, 16)}…</code></> : undefined}
        actions={exp.ok ? <span className={`badge ${exp.data.decision === 'approved' ? 'badge-ok' : exp.data.decision === 'blocked' ? 'badge-failed' : 'badge-warn'}`}>{exp.data.decision}</span> : undefined}
      />
      <EvalsNav current="/evals/experiments" />
      <div className="workspace-page">
      {!exp.ok ? <ApiErrorPanel error={exp.error} /> : (
        <>
          <div className="banner-detail" role="status"><b>{exp.data.reason}</b> The CI gate remains authoritative; this record explains the evidence used for the decision.</div>
          <div className="grid-2" style={{ marginTop: 16 }}>
            <Metrics label="Baseline" metrics={exp.data.baseline} />
            <Metrics label="Candidate" metrics={exp.data.candidate} />
          </div>
          <Card variant="default" style={{ marginTop: 16 }}>
            <h2>Gate tolerances</h2>
            <p className="sub">Pass-rate drop: {formatPercent(exp.data.max_pass_rate_drop)} · Cost increase: {formatPercent(exp.data.max_cost_increase)} · Duration increase: {formatPercent(exp.data.max_duration_increase)}</p>
            <p className="sub">Evidence SHA-256: <code style={{ overflowWrap: 'anywhere' }}>{exp.data.evidence_sha256}</code></p>
            <RouteButton variant="secondary" size="sm" href={`/console-api/experiments/${exp.data.id}/export`}>Download decision JSON</RouteButton>
            <RouteButton variant="secondary" size="sm" href={`/console-api/experiments/${exp.data.id}/proof/export`}>Download Proof Pack</RouteButton>
            <RouteButton variant="secondary" size="sm" href={`/console-api/experiments/${exp.data.id}/episode/export`}>Download Episode Pack</RouteButton>
            {attestation?.ok ? <RouteButton variant="secondary" size="sm" href={`/console-api/experiments/${exp.data.id}/attestation`}>Download attestation</RouteButton> : null}
            {exp.data.decision === 'approved' && !exp.data.approval ? (
              <ApprovalForm experimentId={exp.data.id} />
            ) : exp.data.approval ? (
              <div className="banner-detail" style={{ marginTop: 16 }}>
                <b>Explicit release decision: {exp.data.approval.decision}.</b>{' '}
                {exp.data.approval.comment || 'No note was added.'}
              </div>
            ) : null}
          </Card>
          <Card variant="default" style={{ marginTop: 16 }} aria-labelledby="attestation-heading">
            <div className="section-title">
              <div>
                <h2 id="attestation-heading">Release attestation</h2>
                <p className="sub">A signed artifact that binds this release decision to the exact Proof Pack.</p>
              </div>
              {attestation?.ok ? <span className="badge badge-ok">Verified</span> : <span className="badge">Not attached</span>}
            </div>
            {attestation?.ok ? (
              <div className="metric-grid">
                <div><span className="sub">Signer</span><b>{attestation.data.attestation.signer_id}</b></div>
                <div><span className="sub">Decision</span><b>{attestation.data.attestation.decision}</b></div>
                <div><span className="sub">Issued</span><b>{formatTime(attestation.data.attestation.issued_at)}</b></div>
                <div><span className="sub">Attestation ID</span><code>{attestation.data.attestation.attestation_id}</code></div>
              </div>
            ) : (
              <p className="sub">Generate the attestation in CI with <code>bindle-proof attest</code>, then attach it through the authenticated API. The private signing key never enters Bindle.</p>
            )}
          </Card>
        </>
      )}
      </div>
    </div>
  );
}
