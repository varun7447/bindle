import { describe, expect, it } from 'vitest';
import type { Run, StepSummary } from './types';
import { turnHealth } from './turn-health';

const run = (overrides: Partial<Run> = {}): Run => ({
  trace_id: 'a'.repeat(32),
  started_at: '2026-12-06T00:00:00.000Z',
  duration_ms: 120,
  status: 'ok',
  root_status: 'success',
  steps: 2,
  failed_steps: 0,
  input_tokens: 10,
  output_tokens: 20,
  cost_usd: 0.01,
  cost_partial: false,
  cost_unknown_steps: 0,
  agent: 'demo',
  agent_version: 'v1',
  framework: 'test',
  environment: 'local',
  session_id: '',
  ...overrides,
});

const step = (overrides: Partial<StepSummary> = {}): StepSummary => ({
  step_id: 'b'.repeat(16),
  parent_step_id: '',
  name: 'answer',
  type: 'llm_call',
  status: 'success',
  attempt: 0,
  start_time: '2026-12-06T00:00:00.000Z',
  duration_ms: 120,
  provider: 'test',
  model: 'test',
  tool_name: '',
  input_tokens: 10,
  output_tokens: 20,
  cached_tokens: 0,
  cost_usd: 0.01,
  cost_known: true,
  error_message: '',
  input_bytes: 10,
  output_bytes: 20,
  reasoning_bytes: 0,
  redacted: false,
  ...overrides,
});

describe('turnHealth', () => {
  it('passes a complete run with no review signals', () => {
    const result = turnHealth(run(), [step()]);

    expect(result.status).toBe('pass');
    expect(result.checks.every((check) => check.status === 'pass')).toBe(true);
  });

  it('distinguishes failure from evidence that needs review', () => {
    const result = turnHealth(
      run({ status: 'failed', failed_steps: 1, cost_partial: true, cost_unknown_steps: 1 }),
      [step({ attempt: 1, security_flags: ['prompt_injection'] })],
    );

    expect(result.status).toBe('fail');
    expect(result.checks.find((check) => check.id === 'execution')?.status).toBe('fail');
    expect(result.checks.find((check) => check.id === 'accounting')?.status).toBe('review');
    expect(result.checks.find((check) => check.id === 'policy')?.status).toBe('review');
  });

  it('does not call missing output a failure', () => {
    const result = turnHealth(run({ output_tokens: 0 }), [step({ output_bytes: 0 })]);

    expect(result.status).toBe('review');
    expect(result.checks.find((check) => check.id === 'evidence')?.status).toBe('review');
  });
});
