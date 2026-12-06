import { ApiErrorPanel, settle } from '@/components/ui';
import { SettingsSectionHeader } from '@/components/SettingsSectionHeader';
import { ConsoleTable } from '@/components/ConsoleTable';
import { Card, Table } from '@heroui/react';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatRelative, formatTime } from '@/lib/format';
import { keyStatus } from '@/lib/keys';
import { CreateKeyForm, RevokeKeyForm, RotateKeyForm } from './KeyForms';
import { MgmtKeys } from './MgmtKeys';

export const dynamic = 'force-dynamic';

const STATUS_LABEL = {
  active: { cls: 'badge badge-ok', icon: '✓', text: 'Active' },
  rotating: { cls: 'badge badge-warn', icon: '↻', text: 'Rotating' },
  expired: { cls: 'badge', icon: '–', text: 'Expired' },
  revoked: { cls: 'badge badge-failed', icon: '✕', text: 'Revoked' },
} as const;

export default async function KeysPage() {
  await requireSession('/settings/keys');
  const [me, keys, features] = await Promise.all([settle(api.me()), settle(api.keys()), settle(api.features())]);
  const passportsOn = features.ok && features.data.features.includes('passports');
  const now = Date.now();
  const canManage = me.ok && me.data.can_manage_keys;

  return (
    <>
      <div className="section-intro">
        <SettingsSectionHeader
          eyebrow="Access management"
          title="Ingest keys"
          description="Agents use these keys to send traces. Bindle stores only a hash, and a key is shown once when created or rotated."
        />
      </div>
      {!keys.ok ? (
        <ApiErrorPanel error={keys.error} />
      ) : (
        <div className="stack">
          {!canManage ? (
            <div className="notice" role="note">
              <span aria-hidden="true">ⓘ</span>
              <div>Only owners and admins can create, rotate or revoke keys.</div>
            </div>
          ) : null}
          <Card className="settings-surface-card" variant="default" aria-label="Keys">
            <div className="section-title settings-resource-header">
              <div>
                <h2>Ingest keys</h2>
                <span className="sub">{keys.data.keys.length} configured</span>
              </div>
              {canManage ? <CreateKeyForm /> : null}
            </div>
            {keys.data.keys.length === 0 ? (
              <div className="empty">No keys yet. Create one to connect your first agent.</div>
            ) : (
              <ConsoleTable ariaLabel="Ingest keys" className="keys-table">
                <Table.Header>
                  <Table.Column isRowHeader>Name</Table.Column>
                  <Table.Column>Key</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column>Created</Table.Column>
                  <Table.Column>Last used</Table.Column>
                  {canManage ? <Table.Column>Actions</Table.Column> : null}
                </Table.Header>
                <Table.Body>
                  {keys.data.keys.map((k) => {
                    const status = keyStatus(k, now);
                    const label = STATUS_LABEL[status];
                    return (
                      <Table.Row key={k.id} id={k.id}>
                        <Table.Cell className="truncate">{k.name}</Table.Cell>
                        <Table.Cell className="mono">{k.display_prefix}…</Table.Cell>
                        <Table.Cell>
                          <span className={label.cls}>
                            <span aria-hidden="true">{label.icon}</span> {label.text}
                          </span>
                          {status === 'rotating' && k.expires_at ? (
                            <div className="sub" title={formatTime(k.expires_at)}>
                              stops at {formatTime(k.expires_at)}
                            </div>
                          ) : null}
                        </Table.Cell>
                        <Table.Cell><span title={formatTime(k.created_at)}>{formatRelative(k.created_at, now)}</span></Table.Cell>
                        <Table.Cell>{k.last_used_at ? formatRelative(k.last_used_at, now) : <span className="sub">Never</span>}</Table.Cell>
                        {canManage ? (
                          <Table.Cell>
                            {status === 'active' ? (
                              <div className="key-actions">
                                <RotateKeyForm id={k.id} />
                                <RevokeKeyForm id={k.id} name={k.name} />
                              </div>
                            ) : status === 'rotating' ? (
                              <RevokeKeyForm id={k.id} name={k.name} />
                            ) : null}
                          </Table.Cell>
                        ) : null}
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </ConsoleTable>
            )}
          </Card>
          {passportsOn ? <MgmtKeys canManage={canManage} /> : null}
        </div>
      )}
    </>
  );
}
