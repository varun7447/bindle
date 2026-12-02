import type { AgentChecks } from './evals';
import type { GradingResponse } from './grading';

export type ContractCoverage = {
  passport: 'unknown' | 'observed' | 'drift';
  driftCount: number;
  checkedRuns: number;
  checkCount: number;
  outcomeRuns: number;
  proof: 'incomplete' | 'partial';
};

export function contractCoverage({
  passportActive,
  driftSignals,
  driftFindings,
  checks,
  grading,
}: {
  passportActive: boolean;
  driftSignals: number;
  driftFindings: number;
  checks?: AgentChecks;
  grading?: GradingResponse;
}): ContractCoverage {
  const driftCount = driftSignals + driftFindings;
  const checkedRuns = checks?.versions.reduce((sum, version) => sum + version.runs_checked, 0) ?? 0;
  const checkCount = checks ? new Set(checks.scores.map((score) => score.name)).size : 0;
  const outcomeRuns = grading?.grades.reduce((sum, grade) => sum + grade.evaluated_runs, 0) ?? 0;

  return {
    passport: !passportActive ? 'unknown' : driftCount > 0 ? 'drift' : 'observed',
    driftCount,
    checkedRuns,
    checkCount,
    outcomeRuns,
    proof: passportActive && checkedRuns > 0 ? 'partial' : 'incomplete',
  };
}
