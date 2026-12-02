'use client';

import { useActionState } from 'react';
import { assignDataPlaneAction, type DataPlaneActionState } from './actions';

const idle: DataPlaneActionState = { kind: 'idle' };

export function AssignmentForm({ dataPlaneID, assigned, disabled }: { dataPlaneID: string; assigned: boolean; disabled?: boolean }) {
  const [state, action, pending] = useActionState(assignDataPlaneAction, idle);
  return (
    <form action={action}>
      <input type="hidden" name="data_plane_id" value={dataPlaneID} />
      <button type="submit" className={assigned ? 'btn btn-secondary' : 'btn btn-primary'} disabled={disabled || assigned || pending}>
        {assigned ? 'Active destination' : pending ? 'Switching…' : 'Use for ingest'}
      </button>
      {state.kind === 'saved' ? <span className="sub" role="status" style={{ marginLeft: 8 }}>Routing updated</span> : null}
      {state.kind === 'error' ? <span className="notice notice-error" role="alert" style={{ display: 'inline-block', marginTop: 8 }}>{state.message}</span> : null}
    </form>
  );
}
