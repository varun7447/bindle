'use client';

import { useActionState, useState } from 'react';
import { Button, Card } from '@heroui/react';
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
          <label>
            <span className="review-section-label">Passport JSON</span>
            <textarea name="passport" value={document} onChange={(event) => setDocument(event.target.value)} rows={12} spellCheck={false} />
          </label>
          <label>
            <span className="review-section-label">History window</span>
            <select name="window" defaultValue="7d">
              <option value="24h">Last 24 hours</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </select>
          </label>
          <Button type="submit" variant="primary" isDisabled={pending}>{pending ? 'Scanning…' : 'Scan history'}</Button>
          {state.kind === 'error' ? <p className="notice notice-error" role="alert">{state.message}</p> : null}
          {state.kind === 'result' ? <Result result={state.preflight} /> : null}
        </form>
      ) : null}
    </Card>
  );
}
