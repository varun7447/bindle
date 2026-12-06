import { ApiErrorPanel, settle } from '@/components/ui';
import { ConsoleTable } from '@/components/ConsoleTable';
import { SettingsSectionHeader } from '@/components/SettingsSectionHeader';
import { Card, Table } from '@heroui/react';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatTime } from '@/lib/format';
import { SettingsForm } from './SettingsForm';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  await requireSession('/settings/sdk');
  const [me, config] = await Promise.all([settle(api.me()), settle(api.config())]);
  const canEdit = me.ok && me.data.can_manage_keys;
  return (
    <>
      <div className="section-intro">
        <SettingsSectionHeader
          eyebrow="Data controls"
          title="SDK settings"
          description={<>Change how agents send traces without redeploying. These settings are a ceiling: code can only be stricter.{config.ok && config.data.updated_at ? ` Last changed ${formatTime(config.data.updated_at)}.` : ''}</>}
        />
      </div>
      {!config.ok ? (
        <ApiErrorPanel error={config.error} />
      ) : (
        <>
          {!canEdit ? (
            <div className="notice" role="note" style={{ marginBottom: 16 }}>
              <span aria-hidden="true">ⓘ</span>
              <div>Only owners and admins can change these settings.</div>
            </div>
          ) : null}
          <Card className="settings-surface-card settings-surface-card-flush" variant="default" aria-labelledby="sdk-settings-h">
            <div className="section-title settings-resource-header">
              <div>
                <h2 id="sdk-settings-h">SDK settings</h2>
                <span className="sub">Version {config.data.version} · current workspace configuration</span>
              </div>
              <SettingsForm config={config.data} canEdit={canEdit} />
            </div>
            <ConsoleTable ariaLabel="SDK settings">
              <Table.Header>
                <Table.Column isRowHeader>Setting</Table.Column>
                <Table.Column>Current value</Table.Column>
                <Table.Column>What it controls</Table.Column>
              </Table.Header>
              <Table.Body>
                <Table.Row id="sampling">
                  <Table.Cell><b>Sampling</b></Table.Cell>
                  <Table.Cell>{Math.round(config.data.sample_rate * 100000) / 1000}% of traces</Table.Cell>
                  <Table.Cell><span className="sub">Whole traces are kept or dropped together.</span></Table.Cell>
                </Table.Row>
                <Table.Row id="content-capture">
                  <Table.Cell><b>Content capture</b></Table.Cell>
                  <Table.Cell><span className={`badge ${config.data.capture_content ? 'badge-ok' : ''}`}>{config.data.capture_content ? 'Enabled' : 'Disabled'}</span></Table.Cell>
                  <Table.Cell><span className="sub">Prompts, outputs, and reasoning content.</span></Table.Cell>
                </Table.Row>
                <Table.Row id="extra-redaction">
                  <Table.Cell><b>Extra redaction</b></Table.Cell>
                  <Table.Cell>{config.data.redact_patterns.length ? `${config.data.redact_patterns.length} custom pattern${config.data.redact_patterns.length === 1 ? '' : 's'}` : 'None configured'}</Table.Cell>
                  <Table.Cell><span className="sub">Additional workspace redaction rules.</span></Table.Cell>
                </Table.Row>
              </Table.Body>
            </ConsoleTable>
          </Card>
        </>
      )}
    </>
  );
}
