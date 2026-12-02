'use client';

import { useActionState } from 'react';
import { approveExperimentAction, type EvalActionState } from '../../actions';

const idle: EvalActionState = { kind: 'idle' };

export function ApprovalForm({ experimentId }: { experimentId: string }) {
  const [state, action, pending] = useActionState(approveExperimentAction, idle);
  return (
    <form action={action} className="stack" style={{ marginTop: 16, maxWidth: 560 }}>
      <input type="hidden" name="experiment_id" value={experimentId} />
      <label>
        Release approval note
        <textarea name="comment" rows={3} placeholder="Why is this candidate ready to release?" />
      </label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" name="decision" value="approved" disabled={pending}>
          {pending ? 'Recording…' : 'Approve release'}
        </button>
        <button className="btn btn-danger" name="decision" value="blocked" disabled={pending}>
          Block release
        </button>
      </div>
      {state.kind === 'error' ? <span className="sub" role="alert" style={{ color: 'var(--critical-text)' }}>{state.message}</span> : null}
    </form>
  );
}
