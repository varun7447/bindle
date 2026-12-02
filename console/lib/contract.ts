import { formatCost, formatDuration, formatTime } from './format';
import type { RunStory } from './story';
import type { Run, StepSummary } from './types';

export type ContractStatus = 'observed' | 'drift' | 'unavailable';

export interface ContractEvidence {
  status: ContractStatus;
  headline: string;
  detail: string;
  driftSteps: number;
  securitySteps: number;
  redactedSteps: number;
  retriedSteps: number;
  unknownCost: boolean;
}

/**
 * Summarise only metadata and already-redacted explanation text. This is safe
 * to copy into an incident ticket without including prompt or tool payloads.
 */
export function incidentSummary(run: Run, steps: StepSummary[], story: RunStory, linkedRuns = 0): string {
  const lines = [
    'Bindle incident summary',
    `Run: ${run.trace_id}`,
    `Agent: ${run.agent || 'Unnamed agent'}${run.agent_version ? ` · ${run.agent_version}` : ''}`,
    `Status: ${run.status}`,
    `Started: ${formatTime(run.started_at)}`,
    `Duration: ${formatDuration(run.duration_ms)}`,
    `Steps: ${run.steps}${run.failed_steps ? ` · ${run.failed_steps} failed` : ''}`,
    `Cost: ${formatCost(run.cost_usd, run.cost_partial)}`,
  ];

  if (run.framework) lines.push(`Framework: ${run.framework}`);
  if (run.environment) lines.push(`Environment: ${run.environment}`);
  if (linkedRuns) lines.push(`Linked runs: ${linkedRuns}`);

  const security = steps.filter((step) => step.security_flags?.length).length;
  const drift = steps.filter((step) => step.passport_drift?.length).length;
  const redacted = steps.filter((step) => step.redacted || step.data_classes?.length).length;
  if (security || drift || redacted) {
    lines.push(
      `Signals: ${security} security step${security === 1 ? '' : 's'}, ${drift} passport-drift step${drift === 1 ? '' : 's'}, ${redacted} redacted step${redacted === 1 ? '' : 's'}`,
    );
  }

  lines.push('', 'What Bindle observed:');
  for (const line of story.lines.slice(0, 8)) lines.push(`- ${line.text}`);
  if (!story.lines.length) lines.push('- No explanatory step signals were recorded.');
  lines.push('', 'Payloads are omitted; use the run page for redacted step evidence and replay.');
  return lines.join('\n');
}

export function contractEvidence(run: Run, steps: StepSummary[]): ContractEvidence {
  const driftSteps = steps.filter((step) => step.passport_drift?.length).length;
  const securitySteps = steps.filter((step) => step.security_flags?.length).length;
  const redactedSteps = steps.filter((step) => step.redacted || step.data_classes?.length).length;
  const retriedSteps = steps.filter((step) => step.attempt > 0).length;
  const hasPassportSignal = steps.some((step) => Array.isArray(step.passport_drift));

  if (driftSteps) {
    return {
      status: 'drift',
      headline: 'Drift detected',
      detail: `${driftSteps} step${driftSteps === 1 ? '' : 's'} carried an observation outside the declared passport.`,
      driftSteps,
      securitySteps,
      redactedSteps,
      retriedSteps,
      unknownCost: run.cost_partial,
    };
  }

  if (hasPassportSignal) {
    return {
      status: 'observed',
      headline: 'No drift observed',
      detail: 'Passport checks ran for this trace and did not report a deviation.',
      driftSteps,
      securitySteps,
      redactedSteps,
      retriedSteps,
      unknownCost: run.cost_partial,
    };
  }

  return {
    status: 'unavailable',
    headline: 'No passport evidence',
    detail: 'This trace does not include passport checks, so Bindle cannot make a contract claim.',
    driftSteps,
    securitySteps,
    redactedSteps,
    retriedSteps,
    unknownCost: run.cost_partial,
  };
}
