import Link from 'next/link';
import { Card } from '@heroui/react';
import { CheckCircleIcon, LayersIcon } from '@/components/Icons';
import { ApiErrorPanel, settle } from '@/components/ui';
import { api } from '@/lib/api';
import type { AgentChecks } from '@/lib/evals';
import type { GradingResponse } from '@/lib/grading';

function State({ tone, children }: { tone: 'good' | 'warning' | 'muted'; children: React.ReactNode }) {
  return <span className={`contract-state contract-state-${tone}`}>{children}</span>;
}

export async function ContractCenter({
  agent,
  window,
  checks,
  grading,
  passportsOn,
}: {
  agent: string;
  window: string;
  checks?: AgentChecks;
  grading?: GradingResponse;
  passportsOn: boolean;
}) {
  const [passport, drift] = passportsOn
    ? await Promise.all([settle(api.agentPassport(agent)), settle(api.passportDrift(window))])
    : [undefined, undefined];
  const passportActive = passport?.ok && passport.data.active;
  const driftSignals = drift?.ok ? drift.data.signals.filter((signal) => signal.agent === agent) : [];
  const driftFindings = drift?.ok ? drift.data.findings.filter((finding) => finding.agent === agent) : [];
  const checkedRuns = checks?.versions.reduce((sum, version) => sum + version.runs_checked, 0) ?? 0;
  const checkCount = checks ? new Set(checks.scores.map((score) => score.name)).size : 0;
  const outcomeRuns = grading?.grades.reduce((sum, grade) => sum + grade.evaluated_runs, 0) ?? 0;

  return (
    <Card className="contract-center-card" variant="default">
      <div className="section-title section-title-rich">
        <div className="section-title-copy">
          <h2 className="h-icon">
            <LayersIcon />
            Contract coverage
          </h2>
          <span className="sub">What Bindle can currently prove about this agent. Missing evidence stays explicit.</span>
        </div>
        <Link className="contract-center-link" href="/evals">Review evidence</Link>
      </div>

      {passport && !passport.ok ? (
        <div className="contract-center-error"><ApiErrorPanel error={passport.error} /></div>
      ) : (
        <div className="contract-center-grid">
          <div className="contract-center-item">
            <span className="review-section-label">Declared contract</span>
            <strong>{passportActive ? `Passport v${passport.data.active!.version}` : 'Not declared'}</strong>
            <State tone={!passportActive ? 'warning' : driftSignals.length || driftFindings.length ? 'warning' : 'good'}>
              {!passportActive ? 'Unknown' : driftSignals.length || driftFindings.length ? 'Drift observed' : 'Observed'}
            </State>
            <p>
              {!passportActive
                ? 'Bindle cannot make a contract claim until a passport is pushed.'
                : driftSignals.length || driftFindings.length
                  ? `${driftSignals.length + driftFindings.length} observed drift signal${driftSignals.length + driftFindings.length === 1 ? '' : 's'} in this window.`
                  : 'Allowed tools, data classes, and limits are available for observation.'}
            </p>
          </div>
          <div className="contract-center-item">
            <span className="review-section-label">Eval evidence</span>
            <strong>{checkCount ? `${checkCount} check${checkCount === 1 ? '' : 's'}` : 'No checks'}</strong>
            <State tone={checkedRuns > 0 ? 'good' : 'muted'}>{checkedRuns > 0 ? `${checkedRuns} runs checked` : 'No run evidence'}</State>
            <p>Deterministic checks define what good means for preserved evidence.</p>
          </div>
          <div className="contract-center-item">
            <span className="review-section-label">Outcome evidence</span>
            <strong>{outcomeRuns ? `${outcomeRuns} graded runs` : 'Not observed'}</strong>
            <State tone={outcomeRuns > 0 ? 'good' : 'muted'}>{outcomeRuns > 0 ? 'Available' : 'Unknown'}</State>
            <p>Business outcomes are separate from eval scores and may arrive later.</p>
          </div>
          <div className="contract-center-item">
            <span className="review-section-label">Proof status</span>
            <strong>{passportActive && checkedRuns > 0 ? 'Partial proof' : 'Incomplete proof'}</strong>
            <State tone={passportActive && checkedRuns > 0 ? 'warning' : 'muted'}>
              <CheckCircleIcon /> No release decision
            </State>
            <p>Coverage is informative until the required release policy and evidence are present.</p>
          </div>
        </div>
      )}
    </Card>
  );
}
