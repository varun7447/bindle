'use client';

import { useActionState } from 'react';
import { Button, Label, TextArea, TextField } from '@heroui/react';
import { approveExperimentAction, type EvalActionState } from '../../actions';

const idle: EvalActionState = { kind: 'idle' };

export function ApprovalForm({ experimentId }: { experimentId: string }) {
  const [state, action, pending] = useActionState(approveExperimentAction, idle);
  return (
    <form action={action} className="stack" style={{ marginTop: 16, maxWidth: 560 }}>
      <input type="hidden" name="experiment_id" value={experimentId} />
      <TextField name="comment" className="w-full">
        <Label>Release approval note</Label>
        <TextArea rows={3} placeholder="Why is this candidate ready to release?" variant="secondary" />
      </TextField>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Button type="submit" variant="primary" name="decision" value="approved" isDisabled={pending}>
          {pending ? 'Recording…' : 'Approve release'}
        </Button>
        <Button type="submit" variant="danger" name="decision" value="blocked" isDisabled={pending}>
          Block release
        </Button>
      </div>
      {state.kind === 'error' ? <span className="sub" role="alert" style={{ color: 'var(--critical-text)' }}>{state.message}</span> : null}
    </form>
  );
}
