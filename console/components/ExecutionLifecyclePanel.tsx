import { Card } from '@heroui/react';
import { formatTime } from '@/lib/format';
import type { ExecutionLifecycleResponse } from '@/lib/lifecycle';
import { lifecycleLabels } from '@/lib/lifecycle';

function stateTone(state: ExecutionLifecycleResponse['current']['state']): string {
  if (state === 'completed') return 'pass';
  if (state === 'failed' || state === 'cancelled' || state === 'expired') return 'fail';
  if (state === 'waiting_for_approval' || state === 'waiting_for_event') return 'review';
  return 'neutral';
}

export function ExecutionLifecyclePanel({ lifecycle }: { lifecycle: ExecutionLifecycleResponse }) {
  const currentTone = stateTone(lifecycle.current.state);

  return (
    <Card className="execution-lifecycle-panel" variant="default" aria-labelledby="execution-lifecycle-heading">
      <div className="execution-lifecycle-heading">
        <div>
          <div className="sub">Durable execution evidence</div>
          <h2 id="execution-lifecycle-heading">Execution lifecycle</h2>
        </div>
        <span className={`badge execution-lifecycle-status execution-lifecycle-status-${currentTone}`}>
          {lifecycleLabels[lifecycle.current.state]}
        </span>
      </div>
      {lifecycle.current.reason ? <p className="execution-lifecycle-reason">{lifecycle.current.reason}</p> : null}
      <ol className="execution-lifecycle-events">
        {lifecycle.events.map((event) => (
          <li key={event.id} className={`execution-lifecycle-event execution-lifecycle-event-${stateTone(event.to)}`}>
            <span className="execution-lifecycle-dot" aria-hidden="true" />
            <div className="execution-lifecycle-event-copy">
              <strong>{lifecycleLabels[event.to]}</strong>
              <span className="sub">
                {formatTime(event.created_at)}
                {event.reason ? ` · ${event.reason}` : ''}
              </span>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}
