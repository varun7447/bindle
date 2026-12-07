import { DataPlaneIcon } from '@/components/Icons';
import { ConsoleTable } from '@/components/ConsoleTable';
import { ApiErrorPanel, settle } from '@/components/ui';
import { Card, Table } from '@heroui/react';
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
      <Card className="settings-surface-card settings-surface-card-flush" variant="default" aria-labelledby="planes-h" style={{ marginTop: 16 }}>
        <div className="section-title settings-resource-header">
          <div>
            <h2 id="planes-h"><span className="section-icon"><DataPlaneIcon /></span> Registered data planes</h2>
            <span className="sub">{planes.ok ? `${planes.data.data_planes.length} configured · new ingest only` : null}</span>
          </div>
          {canManage ? <RegisterDataPlaneForm /> : null}
        </div>
        {!planes.ok ? <div style={{ padding: 18 }}><ApiErrorPanel error={planes.error} /></div> : planes.data.data_planes.length === 0 ? (
          <div className="empty">No data planes registered yet. Register one to route new ingest.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <ConsoleTable ariaLabel="Registered data planes">
              <Table.Header>
                <Table.Column isRowHeader>Data plane</Table.Column>
                <Table.Column>Profile</Table.Column>
                <Table.Column>Health</Table.Column>
                <Table.Column>Retention</Table.Column>
                <Table.Column>Contract</Table.Column>
                <Table.Column>Routing</Table.Column>
                <Table.Column>Last checked</Table.Column>
              </Table.Header>
              <Table.Body>
                {planes.data.data_planes.map((plane) => {
                  const health = HEALTH[plane.health.state] ?? { cls: 'badge', label: 'No heartbeat' };
                  return (
                    <Table.Row key={plane.data_plane_id} id={plane.data_plane_id}>
                      <Table.Cell><b>{plane.data_plane_id}</b><div className="sub">{plane.region || 'Region not set'}</div></Table.Cell>
                      <Table.Cell>{profileLabel(plane.profile)}</Table.Cell>
                      <Table.Cell><span className={health.cls}>{health.label}</span>{plane.health.failure_class ? <div className="sub">{plane.health.failure_class}</div> : null}</Table.Cell>
                      <Table.Cell>{plane.retention_days} days</Table.Cell>
                      <Table.Cell className="mono">{plane.contract_version}</Table.Cell>
                      <Table.Cell><AssignmentForm dataPlaneID={plane.data_plane_id} assigned={plane.assigned} disabled={!canManage} /></Table.Cell>
                      <Table.Cell>{plane.health.checked_at && !plane.health.checked_at.startsWith('0001-') ? formatRelative(plane.health.checked_at, now) : <span className="sub">Awaiting heartbeat</span>}</Table.Cell>
                    </Table.Row>
                  );
                })}
              </Table.Body>
            </ConsoleTable>
          </div>
        )}
      </Card>
    </>
  );
}
