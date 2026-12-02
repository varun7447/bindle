import { describe, expect, it } from 'vitest';
import { contractCoverage } from './contract-coverage';

describe('contractCoverage', () => {
  it('does not claim a contract without an active passport', () => {
    expect(contractCoverage({ passportActive: false, driftSignals: 0, driftFindings: 0 }).passport).toBe('unknown');
  });

  it('separates observed drift from a clean passport', () => {
    expect(contractCoverage({ passportActive: true, driftSignals: 0, driftFindings: 0 }).passport).toBe('observed');
    expect(contractCoverage({ passportActive: true, driftSignals: 1, driftFindings: 0 }).passport).toBe('drift');
  });

  it('only calls proof partial when the passport and eval evidence both exist', () => {
    expect(contractCoverage({ passportActive: true, driftSignals: 0, driftFindings: 0 }).proof).toBe('incomplete');
    expect(
      contractCoverage({
        passportActive: true,
        driftSignals: 0,
        driftFindings: 0,
        checks: { versions: [{ version: 'v1', runs_checked: 3, checks: [] }], scores: [], window: '7d', agent: 'agent' },
      }).proof,
    ).toBe('partial');
  });
});
