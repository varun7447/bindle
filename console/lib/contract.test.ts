import { describe, expect, it } from 'vitest';
import { contractEvidence, incidentSummary } from './contract';
import { buildStory } from './story';
import type { Run, StepSummary } from './types';

const run: Run = {
  trace_id: '0123456789abcdef0123456789abcdef',
  started_at: '2026-11-25T12:00:00Z',
  duration_ms: 1200,
  status: 'failed',
  root_status: 'failure',
  steps: 2,
  failed_steps: 1,
  input_tokens: 100,
  output_tokens: 40,
  cost_usd: 0.01,
  cost_partial: false,
  cost_unknown_steps: 0,
  agent: 'refund-agent',
  agent_version: 'v2',
  framework: 'langgraph',
  environment: 'test',
  session_id: '',
};

const step = (extra: Partial<StepSummary> = {}): StepSummary => ({
  step_id: 'abcdef0123456789abcdef0123456789',
  parent_step_id: '',
  name: 'refund_payment',
  type: 'tool_call',
  status: 'failure',
  attempt: 0,
  start_time: run.started_at,
  duration_ms: 120,
  provider: '',
  model: '',
  tool_name: 'refund_payment',
  input_tokens: 0,
  output_tokens: 0,
  cached_tokens: 0,
  cost_usd: 0,
  cost_known: true,
  error_message: 'payments API timed out',
  input_bytes: 0,
  output_bytes: 0,
  reasoning_bytes: 0,
  redacted: false,
  ...extra,
});

describe('contractEvidence', () => {
  it('does not claim passport coverage when the signal is absent', () => {
    expect(contractEvidence(run, [step()]).status).toBe('unavailable');
  });

  it('distinguishes observed drift from a clean passport check', () => {
    expect(contractEvidence(run, [step({ passport_drift: ['tool:refund_payment'] })]).status).toBe('drift');
    expect(contractEvidence(run, [step({ passport_drift: [] })]).status).toBe('observed');
  });
});

describe('incidentSummary', () => {
  it('omits payloads and includes deterministic evidence', () => {
    const summary = incidentSummary(run, [step()], buildStory(run, [step()]), 2);
    expect(summary).toContain('refund-agent');
    expect(summary).toContain('Linked runs: 2');
    expect(summary).toContain('Payloads are omitted');
    expect(summary).toContain('refund_payment failed');
    expect(summary).not.toContain('input_bytes');
  });
});
