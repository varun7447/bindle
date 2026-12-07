'use client';

import { useActionState, useState } from 'react';
import { Button, Card, Description, Label, ListBox, Select, TextArea, TextField } from '@heroui/react';
import { LayersIcon } from '@/components/Icons';
import { driftLabel } from '@/lib/passports';
import type { Passport, PassportPreflight as PassportPreflightResult } from '@/lib/passports';
import { passportPreflightAction, type PreflightState } from './actions';

const idle: PreflightState = { kind: 'idle' };

function Result({ result }: { result: PassportPreflightResult }) {
  return (
    <div className="passport-preflight-result" role="status">
      <div className="passport-preflight-summary">
        <strong>{result.steps.toLocaleString()} steps</strong>
        <span>{result.runs.toLocaleString()} runs in the last {result.window}</span>
      </div>
      {result.truncated ? <p className="sub">The scan stopped at the safety limit; this is a sample, not a complete history.</p> : null}
      {result.violations?.length ? (
        <div className="passport-preflight-list">
          {result.violations.map((violation) => (
            <div key={`${violation.kind}:${violation.detail}`} className="passport-preflight-row">
              <strong>{driftLabel(violation.kind)}</strong>
              <span>{violation.detail} · {violation.steps} step{violation.steps === 1 ? '' : 's'} in {violation.runs} run{violation.runs === 1 ? '' : 's'}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="sub">No observed step drift in the scanned history.</p>
      )}
      {result.unknown?.length ? (
        <p className="sub">Not simulated from retained evidence: {result.unknown.map((kind) => driftLabel(kind)).join(', ')}.</p>
      ) : null}
    </div>
  );
}

export function PassportPreflight({ passport }: { passport: Passport }) {
  const [state, action, pending] = useActionState(passportPreflightAction, idle);
  const [open, setOpen] = useState(false);
  const [document, setDocument] = useState(() => JSON.stringify(passport, null, 2));

  return (
    <Card className="passport-preflight-card" variant="default">
      <div className="section-title section-title-rich">
        <div className="section-title-copy">
          <h2 className="h-icon"><LayersIcon /> Historical preflight</h2>
          <span className="sub">Test a proposed contract against retained, redacted evidence before pushing it.</span>
        </div>
        <Button type="button" size="sm" variant="secondary" onPress={() => setOpen((value) => !value)} aria-expanded={open}>
          {open ? 'Close preflight' : 'Run preflight'}
        </Button>
      </div>
      {open ? (
        <form action={action} className="passport-preflight-form">
          <TextField name="passport" className="w-full" value={document} onChange={setDocument}>
            <Label>Passport JSON</Label>
            <TextArea rows={12} spellCheck={false} />
            <Description>Review the proposed contract before scanning retained evidence.</Description>
          </TextField>
          <Select name="window" defaultSelectedKey="7d" className="w-full max-w-64" variant="secondary">
            <Label>History window</Label>
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item id="24h" textValue="Last 24 hours">Last 24 hours<ListBox.ItemIndicator /></ListBox.Item>
                <ListBox.Item id="7d" textValue="Last 7 days">Last 7 days<ListBox.ItemIndicator /></ListBox.Item>
                <ListBox.Item id="30d" textValue="Last 30 days">Last 30 days<ListBox.ItemIndicator /></ListBox.Item>
              </ListBox>
            </Select.Popover>
          </Select>
          <Button type="submit" variant="primary" isDisabled={pending}>{pending ? 'Scanning…' : 'Scan history'}</Button>
          {state.kind === 'error' ? <p className="notice notice-error" role="alert">{state.message}</p> : null}
          {state.kind === 'result' ? <Result result={state.preflight} /> : null}
        </form>
      ) : null}
    </Card>
  );
}
