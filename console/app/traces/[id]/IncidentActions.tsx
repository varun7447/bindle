'use client';

import { useActionState, useRef, useState } from 'react';
import { Button, Dropdown, Label } from '@heroui/react';
import { AlertIcon, CopyIcon, LayersIcon } from '@/components/Icons';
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
  const datasetFormRef = useRef<HTMLFormElement>(null);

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
      <Dropdown className="incident-dropdown">
        <Button variant="outline" size="sm" className="run-action-button">
          <AlertIcon />
          Incident
        </Button>
        <Dropdown.Popover className="run-action-popover">
          <Dropdown.Menu
            onAction={(key) => {
              if (key === 'copy') copySummary();
              if (key === 'dataset') datasetFormRef.current?.requestSubmit();
            }}
          >
            <Dropdown.Item id="copy" textValue={copied ? 'Copied' : 'Copy summary'}>
              <CopyIcon />
              <Label>{copied ? 'Copied' : 'Copy summary'}</Label>
            </Dropdown.Item>
            <Dropdown.Item id="dataset" textValue="Create dataset">
              <LayersIcon />
              <Label>{pending ? 'Creating…' : 'Create dataset'}</Label>
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      <form ref={datasetFormRef} action={action} hidden>
        <input type="hidden" name="trace_id" value={traceId} />
        <input type="hidden" name="agent" value={agent} />
      </form>
      {state.kind === 'error' ? (
        <span className="sub" role="alert">
          {state.message}
        </span>
      ) : null}
    </span>
  );
}
