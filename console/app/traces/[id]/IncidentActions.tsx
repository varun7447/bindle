'use client';

import { useActionState, useState } from 'react';
import { Button } from '@heroui/react';
import { CopyIcon, LayersIcon } from '@/components/Icons';
import { createIncidentDatasetAction, type IncidentDatasetState } from './actions';

export function IncidentActions({
  traceId,
  agent,
  summary,
}: {
  traceId: string;
  agent: string;
  summary: string;
}) {
  const [copied, setCopied] = useState(false);
  const [state, action, pending] = useActionState<IncidentDatasetState, FormData>(createIncidentDatasetAction, { kind: 'idle' });

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span className="incident-actions">
      <Button type="button" size="sm" variant="secondary" className="run-action-button" onPress={copySummary}>
        <CopyIcon />
        {copied ? 'Copied' : 'Copy summary'}
      </Button>
      <form action={action}>
        <input type="hidden" name="trace_id" value={traceId} />
        <input type="hidden" name="agent" value={agent} />
        <Button type="submit" size="sm" variant="primary" className="run-action-button" isDisabled={pending}>
          <LayersIcon />
          {pending ? 'Creating…' : 'Create dataset'}
        </Button>
      </form>
      {state.kind === 'error' ? (
        <span className="sub" role="alert">
          {state.message}
        </span>
      ) : null}
    </span>
  );
}
