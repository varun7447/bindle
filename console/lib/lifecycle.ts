export type LifecycleState =
  | 'queued'
  | 'running'
  | 'waiting_for_approval'
  | 'waiting_for_event'
  | 'resumed'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'expired';

export interface ExecutionLifecycle {
  trace_id: string;
  state: LifecycleState;
  reason?: string;
  actor?: string;
  ref?: string;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface ExecutionLifecycleEvent {
  id: number;
  from?: LifecycleState;
  to: LifecycleState;
  reason?: string;
  actor?: string;
  ref?: string;
  created_at: string;
}

export interface ExecutionLifecycleResponse {
  current: ExecutionLifecycle;
  events: ExecutionLifecycleEvent[];
}

export const lifecycleLabels: Record<LifecycleState, string> = {
  queued: 'Queued',
  running: 'Running',
  waiting_for_approval: 'Waiting for approval',
  waiting_for_event: 'Waiting for event',
  resumed: 'Resumed',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  expired: 'Expired',
};
