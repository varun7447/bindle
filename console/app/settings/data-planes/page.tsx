import { DataPlaneIcon } from '@/components/Icons';
import { ApiErrorPanel, settle } from '@/components/ui';
import { SettingsSectionHeader } from '@/components/SettingsSectionHeader';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { profileLabel } from '@/lib/dataplanes';
import { formatRelative } from '@/lib/format';
import { RegisterDataPlaneForm } from './RegisterForm';
import { AssignmentForm } from './AssignmentForm';

export const dynamic = 'force-dynamic';

const HEALTH: Record<string, { cls: string; label: string }> = {
  healthy: { cls: 'badge badge-ok', label: 'Healthy' },
  degraded: { cls: 'badge badge-warn', label: 'Degraded' },
  unavailable: { cls: 'badge badge-failed', label: 'Unavailable' },
  unknown: { cls: 'badge', label: 'No heartbeat' },
};

export default async function DataPlanesPage() {
  await requireSession('/settings/data-planes');
  const [me, planes] = await Promise.all([settle(api.me()), settle(api.dataPlanes())]);
  const canManage = me.ok && me.data.can_manage_keys;
  const now = Date.now();
  return (
    <>
      <div className="section-intro">
        <SettingsSectionHeader
          eyebrow="Infrastructure"
          title="Data planes"
          description="Route new ingest to a deployment profile while keeping routing metadata and health separate from trace payloads."
        />
      </div>
      {!canManage ? <div className="notice" role="note" style={{ marginBottom: 16 }}>Only owners and admins can register or route data planes.</div> : null}
      {canManage ? (
        <section className="panel" aria-labelledby="register-h">
          <h2 id="register-h"><span className="section-icon"><DataPlaneIcon /></span> Register a data plane</h2>
          <p className="sub">Register a profile first, then route new ingest to it from the table below. Registration is idempotent for the same ID.</p>
          <RegisterDataPlaneForm />
        </section>
      ) : null}
      <section className="panel panel-flush" aria-labelledby="planes-h" style={{ marginTop: 16 }}>
        <div className="section-title"><h2 id="planes-h">Registered data planes</h2><span className="sub">{planes.ok ? `${planes.data.data_planes.length} configured · new ingest only` : null}</span></div>
        {!planes.ok ? <div style={{ padding: 18 }}><ApiErrorPanel error={planes.error} /></div> : planes.data.data_planes.length === 0 ? (
          <div className="empty">No data planes registered yet.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead><tr><th style={{ paddingLeft: 18 }}>Data plane</th><th>Profile</th><th>Health</th><th>Retention</th><th>Contract</th><th>Routing</th><th style={{ paddingRight: 18 }}>Last checked</th></tr></thead>
              <tbody>
                {planes.data.data_planes.map((plane) => {
                  const health = HEALTH[plane.health.state] ?? { cls: 'badge', label: 'No heartbeat' };
                  return (
                    <tr key={plane.data_plane_id}>
                      <td style={{ paddingLeft: 18 }}><b>{plane.data_plane_id}</b><div className="sub">{plane.region || 'Region not set'}</div></td>
                      <td>{profileLabel(plane.profile)}</td>
                      <td><span className={health.cls}>{health.label}</span>{plane.health.failure_class ? <div className="sub">{plane.health.failure_class}</div> : null}</td>
                      <td>{plane.retention_days} days</td>
                      <td className="mono">{plane.contract_version}</td>
                      <td><AssignmentForm dataPlaneID={plane.data_plane_id} assigned={plane.assigned} disabled={!canManage} /></td>
                      <td style={{ paddingRight: 18 }}>{plane.health.checked_at && !plane.health.checked_at.startsWith('0001-') ? formatRelative(plane.health.checked_at, now) : <span className="sub">Awaiting heartbeat</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
