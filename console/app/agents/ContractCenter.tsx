import { Card } from '@heroui/react';
import { CheckCircleIcon, LayersIcon } from '@/components/Icons';
import { ApiErrorPanel, settle } from '@/components/ui';
import { api } from '@/lib/api';
import type { AgentChecks } from '@/lib/evals';
import type { GradingResponse } from '@/lib/grading';
import { contractCoverage } from '@/lib/contract-coverage';
import { RouteButton } from '@/components/RouteButton';
import { PassportPreflight } from './PassportPreflight';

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
  const coverage = contractCoverage({
    passportActive: !!passportActive,
    driftSignals: driftSignals.length,
    driftFindings: driftFindings.length,
    checks,
    grading,
  });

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
        <RouteButton href="/evals" variant="secondary" size="sm" className="agent-action-button">
          Review evidence
        </RouteButton>
      </div>

      {passport && !passport.ok ? (
        <div className="contract-center-error"><ApiErrorPanel error={passport.error} /></div>
      ) : (
        <>
          <div className="contract-center-grid">
            <div className="contract-center-item">
              <span className="review-section-label">Declared contract</span>
              <strong>{passportActive ? `Passport v${passport.data.active!.version}` : 'Not declared'}</strong>
              <State tone={coverage.passport === 'unknown' || coverage.passport === 'drift' ? 'warning' : 'good'}>
                {coverage.passport === 'unknown' ? 'Unknown' : coverage.passport === 'drift' ? 'Drift observed' : 'Observed'}
              </State>
              <p>
                {coverage.passport === 'unknown'
                  ? 'Bindle cannot make a contract claim until a passport is pushed.'
                  : coverage.passport === 'drift'
                    ? `${coverage.driftCount} observed drift signal${coverage.driftCount === 1 ? '' : 's'} in this window.`
                    : 'Allowed tools, data classes, and limits are available for observation.'}
              </p>
            </div>
            <div className="contract-center-item">
              <span className="review-section-label">Eval evidence</span>
              <strong>{coverage.checkCount ? `${coverage.checkCount} check${coverage.checkCount === 1 ? '' : 's'}` : 'No checks'}</strong>
              <State tone={coverage.checkedRuns > 0 ? 'good' : 'muted'}>{coverage.checkedRuns > 0 ? `${coverage.checkedRuns} runs checked` : 'No run evidence'}</State>
              <p>Deterministic checks define what good means for preserved evidence.</p>
            </div>
            <div className="contract-center-item">
              <span className="review-section-label">Outcome evidence</span>
              <strong>{coverage.outcomeRuns ? `${coverage.outcomeRuns} graded runs` : 'Not observed'}</strong>
              <State tone={coverage.outcomeRuns > 0 ? 'good' : 'muted'}>{coverage.outcomeRuns > 0 ? 'Available' : 'Unknown'}</State>
              <p>Business outcomes are separate from eval scores and may arrive later.</p>
            </div>
            <div className="contract-center-item">
              <span className="review-section-label">Proof status</span>
              <strong>{coverage.proof === 'partial' ? 'Partial proof' : 'Incomplete proof'}</strong>
              <State tone={coverage.proof === 'partial' ? 'warning' : 'muted'}>
                <CheckCircleIcon /> No release decision
              </State>
              <p>Coverage is informative until the required release policy and evidence are present.</p>
            </div>
          </div>
          {passportActive ? <PassportPreflight passport={passport.data.active!.passport} /> : null}
        </>
      )}
    </Card>
  );
}
