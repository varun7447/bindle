import { ApiErrorPanel, settle } from '@/components/ui';
import { ConsoleTable } from '@/components/ConsoleTable';
import { Card, Table } from '@heroui/react';
import { api } from '@/lib/api';
import { formatRelative, formatTime } from '@/lib/format';
import { SCOPE_LABEL } from '@/lib/passports';
import { CreateMgmtKeyForm, RevokeMgmtKeyForm } from './KeyForms';

/** Management keys: for the CLI and CI (passports), never for agents. */
export async function MgmtKeys({ canManage }: { canManage: boolean }) {
  const res = await settle(api.mgmtKeys());
  const now = Date.now();
  return (
    <Card className="settings-surface-card" variant="default" aria-labelledby="mgmt-h" style={{ marginTop: 16 }}>
      <div className="section-title settings-resource-header" style={{ padding: 0 }}>
        <div>
          <h2 id="mgmt-h">Management keys</h2>
          <span className="sub">For the CLI and CI, e.g. pushing passports. Agents can&apos;t use them, and ingest keys can&apos;t do this.</span>
        </div>
        {canManage && res.ok ? <CreateMgmtKeyForm scopes={res.data.scopes} /> : null}
      </div>
      {!res.ok ? (
        <ApiErrorPanel error={res.error} />
      ) : (
        <div className="stack" style={{ marginTop: 12 }}>
          {res.data.keys.length === 0 ? (
            <div className="empty">No management keys.</div>
          ) : (
            <ConsoleTable ariaLabel="Management keys">
              <Table.Header>
                <Table.Column isRowHeader>Name</Table.Column>
                <Table.Column>Key</Table.Column>
                <Table.Column>May</Table.Column>
                <Table.Column>Created</Table.Column>
                <Table.Column>Last used</Table.Column>
                {canManage ? <Table.Column>Actions</Table.Column> : null}
              </Table.Header>
              <Table.Body>
                {res.data.keys.map((k) => (
                  <Table.Row key={k.id} id={k.id}>
                    <Table.Cell className="truncate">{k.name}</Table.Cell>
                    <Table.Cell className="mono">{k.display_prefix}…</Table.Cell>
                    <Table.Cell>{k.scopes.map((s) => SCOPE_LABEL[s] ?? s).join(', ')}</Table.Cell>
                    <Table.Cell><span title={formatTime(k.created_at)}>{formatRelative(k.created_at, now)}</span></Table.Cell>
                    <Table.Cell>
                      {k.revoked_at ? (
                        <span className="badge badge-failed">
                          <span aria-hidden="true">✕</span> Revoked
                        </span>
                      ) : k.last_used_at ? (
                        formatRelative(k.last_used_at, now)
                      ) : (
                        <span className="sub">Never</span>
                      )}
                    </Table.Cell>
                    {canManage ? <Table.Cell>{k.revoked_at ? null : <RevokeMgmtKeyForm id={k.id} name={k.name} />}</Table.Cell> : null}
                  </Table.Row>
                ))}
              </Table.Body>
            </ConsoleTable>
          )}
        </div>
      )}
    </Card>
  );
}
