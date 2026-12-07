'use client';

import { useActionState } from 'react';
import { Button } from '@heroui/react';
import { assignDataPlaneAction, type DataPlaneActionState } from './actions';

const idle: DataPlaneActionState = { kind: 'idle' };

export function AssignmentForm({ dataPlaneID, assigned, disabled }: { dataPlaneID: string; assigned: boolean; disabled?: boolean }) {
  const [state, action, pending] = useActionState(assignDataPlaneAction, idle);
  return (
    <form action={action}>
      <input type="hidden" name="data_plane_id" value={dataPlaneID} />
      <Button type="submit" variant={assigned ? 'secondary' : 'primary'} isDisabled={disabled || assigned || pending}>
        {assigned ? 'Active destination' : pending ? 'Switching…' : 'Use for ingest'}
      </Button>
      {state.kind === 'saved' ? <span className="sub" role="status" style={{ marginLeft: 8 }}>Routing updated</span> : null}
      {state.kind === 'error' ? <span className="notice notice-error" role="alert" style={{ display: 'inline-block', marginTop: 8 }}>{state.message}</span> : null}
    </form>
  );
}
