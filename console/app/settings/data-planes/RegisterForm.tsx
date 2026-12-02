'use client';

import { useActionState } from 'react';
import { DATA_PLANE_PROFILES } from '@/lib/dataplanes';
import { registerDataPlaneAction, type DataPlaneActionState } from './actions';

const idle: DataPlaneActionState = { kind: 'idle' };

export function RegisterDataPlaneForm() {
  const [state, action, pending] = useActionState(registerDataPlaneAction, idle);
  return (
    <div className="stack">
      <form action={action} className="filters" style={{ alignItems: 'end', marginBottom: 0, flexWrap: 'wrap' }}>
        <label>
          <span className="sub">ID</span>
          <input name="data_plane_id" placeholder="prod-us-east-1" maxLength={64} required />
        </label>
        <label>
          <span className="sub">Profile</span>
          <select name="profile" defaultValue="local">
            {DATA_PLANE_PROFILES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </label>
        <label>
          <span className="sub">Region</span>
          <input name="region" placeholder="us-east-1" maxLength={64} />
        </label>
        <label style={{ minWidth: 230 }}>
          <span className="sub">Ingest endpoint</span>
          <input name="ingest_endpoint" placeholder="https://ingest.example.com" maxLength={512} />
        </label>
        <label>
          <span className="sub">Contract</span>
          <input name="contract_version" defaultValue="bindle.data.v1" maxLength={64} required />
        </label>
        <label>
          <span className="sub">Retention (days)</span>
          <input name="retention_days" type="number" min={1} max={3650} defaultValue={30} required />
        </label>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? 'Registering…' : 'Register data plane'}</button>
      </form>
      {state.kind === 'saved' ? <div className="notice notice-ok" role="status">Data plane registered.</div> : null}
      {state.kind === 'error' ? <div className="notice notice-error" role="alert">{state.message}</div> : null}
    </div>
  );
}
