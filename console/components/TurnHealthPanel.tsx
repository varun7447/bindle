import { Card } from '@heroui/react';
import type { Run, StepSummary } from '@/lib/types';
import { turnHealth } from '@/lib/turn-health';

const statusLabels = {
  pass: 'Pass',
  review: 'Review',
  fail: 'Fail',
} as const;

export function TurnHealthPanel({ run, steps }: { run: Run; steps: StepSummary[] }) {
  const health = turnHealth(run, steps);

  return (
    <Card className="turn-health-panel" variant="default" aria-labelledby="turn-health-heading">
      <div className="turn-health-heading">
        <div>
          <div className="sub">Built-in deterministic checks</div>
          <h2 id="turn-health-heading">Turn health</h2>
        </div>
        <span className={`badge turn-health-status turn-health-status-${health.status}`}>
          {statusLabels[health.status]}
        </span>
      </div>
      <p className="turn-health-headline">{health.headline}</p>
      <div className="turn-health-grid">
        {health.checks.map((check) => (
          <div className={`turn-health-check turn-health-check-${check.status}`} key={check.id}>
            <div className="turn-health-check-title">
              <span aria-hidden="true">{check.status === 'pass' ? '✓' : check.status === 'fail' ? '×' : '!'}</span>
              <strong>{check.label}</strong>
            </div>
            <span className="sub">{check.detail}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}
