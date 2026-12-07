import type { StepSummary } from './types';

export interface MemoryRetrieval {
  stepId: string;
  name: string;
  durationMs: number;
  outputBytes: number;
  status: string;
  redacted: boolean;
}

export interface MemoryProfile {
  retrievals: MemoryRetrieval[];
  totalBytes: number;
  totalDurationMs: number;
  failures: number;
  redacted: number;
  largest?: MemoryRetrieval;
}

/** Builds a deterministic retrieval/memory profile from the trace waterfall. */
export function memoryProfile(steps: StepSummary[]): MemoryProfile | null {
  const retrievals = steps
    .filter((step) => step.type === 'retrieval')
    .sort((a, b) => a.start_time.localeCompare(b.start_time))
    .map((step) => ({
      stepId: step.step_id,
      name: step.tool_name || step.name,
      durationMs: step.duration_ms,
      outputBytes: step.output_bytes,
      status: step.status,
      redacted: step.redacted,
    }));

  if (retrievals.length === 0) return null;

  return {
    retrievals,
    totalBytes: retrievals.reduce((total, retrieval) => total + retrieval.outputBytes, 0),
    totalDurationMs: retrievals.reduce((total, retrieval) => total + retrieval.durationMs, 0),
    failures: retrievals.filter((retrieval) => retrieval.status === 'failure').length,
    redacted: retrievals.filter((retrieval) => retrieval.redacted).length,
    largest: retrievals.reduce<MemoryRetrieval | undefined>(
      (largest, retrieval) => (!largest || retrieval.outputBytes > largest.outputBytes ? retrieval : largest),
      undefined,
    ),
  };
}
