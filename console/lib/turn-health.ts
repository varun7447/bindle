import type { Run, StepSummary } from './types';

export type TurnHealthStatus = 'pass' | 'review' | 'fail';

export interface TurnHealthCheck {
  id: string;
  label: string;
  status: TurnHealthStatus;
  detail: string;
}

export interface TurnHealth {
  status: TurnHealthStatus;
  headline: string;
  checks: TurnHealthCheck[];
}

export function turnHealth(run: Run, steps: StepSummary[]): TurnHealth {
  const retries = steps.filter((step) => step.attempt > 0).length;
  const securitySignals = steps.reduce((count, step) => count + (step.security_flags?.length ?? 0), 0);
  const driftSignals = steps.reduce((count, step) => count + (step.passport_drift?.length ?? 0), 0);
  const outputEvidence = run.output_tokens > 0 || steps.some((step) => step.output_bytes > 0);

  const checks: TurnHealthCheck[] = [
    run.failed_steps > 0 || run.status === 'failed'
      ? {
          id: 'execution',
          label: 'Execution completed',
          status: 'fail',
          detail: `${run.failed_steps || 1} step${run.failed_steps === 1 ? '' : 's'} failed.`,
        }
      : run.status === 'unknown'
        ? {
            id: 'execution',
            label: 'Execution completed',
            status: 'review',
            detail: 'The trace has no terminal status.',
          }
        : {
            id: 'execution',
            label: 'Execution completed',
            status: 'pass',
            detail: 'No failed steps were recorded.',
          },
    run.cost_partial
      ? {
          id: 'accounting',
          label: 'Cost accounting',
          status: 'review',
          detail: `${run.cost_unknown_steps} model step${run.cost_unknown_steps === 1 ? '' : 's'} have no known price.`,
        }
      : {
          id: 'accounting',
          label: 'Cost accounting',
          status: 'pass',
          detail: 'Every priced model step has a known cost.',
        },
    retries > 0
      ? {
          id: 'retries',
          label: 'Retry pressure',
          status: 'review',
          detail: `${retries} step${retries === 1 ? '' : 's'} retried during this run.`,
        }
      : {
          id: 'retries',
          label: 'Retry pressure',
          status: 'pass',
          detail: 'No retries were recorded.',
        },
    securitySignals > 0 || driftSignals > 0
      ? {
          id: 'policy',
          label: 'Safety and policy signals',
          status: 'review',
          detail: [
            securitySignals ? `${securitySignals} security signal${securitySignals === 1 ? '' : 's'}` : '',
            driftSignals ? `${driftSignals} passport drift signal${driftSignals === 1 ? '' : 's'}` : '',
          ]
            .filter(Boolean)
            .join('; ') + '.',
        }
      : {
          id: 'policy',
          label: 'Safety and policy signals',
          status: 'pass',
          detail: 'No security or passport-drift signals were recorded.',
        },
    outputEvidence
      ? {
          id: 'evidence',
          label: 'Output evidence',
          status: 'pass',
          detail: 'The trace contains output evidence for the turn.',
        }
      : {
          id: 'evidence',
          label: 'Output evidence',
          status: 'review',
          detail: 'No output bytes or output tokens were captured.',
        },
  ];

  const status = checks.some((check) => check.status === 'fail')
    ? 'fail'
    : checks.some((check) => check.status === 'review')
      ? 'review'
      : 'pass';

  return {
    status,
    headline:
      status === 'fail'
        ? 'This turn needs correction.'
        : status === 'review'
          ? 'This turn completed with evidence to review.'
          : 'This turn passed the built-in health checks.',
    checks,
  };
}
