import { ApiErrorPanel, settle } from '@/components/ui';
import { ConsoleTable } from '@/components/ConsoleTable';
import { SettingsSectionHeader } from '@/components/SettingsSectionHeader';
import { Card, Table } from '@heroui/react';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { LimitsForm } from './LimitsForm';

export const dynamic = 'force-dynamic';

export default async function LimitsPage() {
  await requireSession('/settings/limits');
  const [me, limits, insights] = await Promise.all([settle(api.me()), settle(api.limits()), settle(api.insights('7d'))]);
  const canEdit = me.ok && me.data.can_manage_keys;
  const agents = insights.ok ? insights.data.agents.map((a) => a.agent).filter(Boolean) : [];
  return (
    <>
      <div className="section-intro">
        <SettingsSectionHeader
          eyebrow="Runtime governance"
          title="Agent limits"
          description={<>Pause an agent, cap steps or tokens, stop repeated tool calls, or set a daily budget. Limits take effect where your agent calls <code>bindle.check_limits()</code> or <code>checkLimits()</code>.</>}
        />
      </div>
      {!limits.ok ? (
        <ApiErrorPanel error={limits.error} />
      ) : (
        <>
          {!canEdit ? (
            <div className="notice" role="note" style={{ marginBottom: 16 }}>
              <span aria-hidden="true">ⓘ</span>
              <div>Only owners and admins can change agent limits.</div>
            </div>
          ) : null}
          <Card className="settings-surface-card settings-surface-card-flush" variant="default" aria-labelledby="limits-h">
            <div className="section-title settings-resource-header">
              <div>
                <h2 id="limits-h">Configured limits</h2>
                <span className="sub">{limits.data.limits.length} configured</span>
              </div>
            </div>
            {limits.data.limits.length === 0 ? (
              <div className="empty">No agent limits configured yet. Add one from the agent check card below.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <ConsoleTable ariaLabel="Configured agent limits">
                  <Table.Header>
                    <Table.Column isRowHeader>Agent</Table.Column>
                    <Table.Column>Status</Table.Column>
                    <Table.Column>Max steps</Table.Column>
                    <Table.Column>Max tokens</Table.Column>
                    <Table.Column>Repeated calls</Table.Column>
                    <Table.Column>Daily budget</Table.Column>
                    <Table.Column>Budget action</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {limits.data.limits.map((limit) => (
                      <Table.Row key={limit.agent} id={limit.agent}>
                        <Table.Cell><b>{limit.agent}</b></Table.Cell>
                        <Table.Cell>{limit.paused ? <span className="badge badge-failed">Paused</span> : <span className="badge badge-ok">Running</span>}</Table.Cell>
                        <Table.Cell>{limit.max_steps_per_run || 'No limit'}</Table.Cell>
                        <Table.Cell>{limit.max_tokens_per_run || 'No limit'}</Table.Cell>
                        <Table.Cell>{limit.max_repeat_calls || 'No limit'}</Table.Cell>
                        <Table.Cell>{limit.daily_budget_usd ? `$${limit.daily_budget_usd}` : 'No limit'}</Table.Cell>
                        <Table.Cell>{limit.pause_over_budget ? 'Pause' : 'Continue'}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </ConsoleTable>
              </div>
            )}
          </Card>
          <Card className="settings-surface-card" variant="default" style={{ marginTop: 16 }}>
            <div className="section-title settings-resource-header">
              <div>
                <h2>Add the check to your agent</h2>
                <p className="sub">Call the SDK check at the start of each step so limits can pause or stop the run.</p>
              </div>
              <LimitsForm data={limits.data} agents={agents} canEdit={canEdit} />
            </div>
            <pre className="code mono">{`import bindle

bindle.init(agent="refunds")

while not done:
    bindle.check_limits()   # raises bindle.LimitExceeded when paused or over a limit
    step()`}</pre>
            <p className="sub" style={{ marginBottom: 0 }}>
              A row for <code>*</code> applies to every agent without a row of its own. Steps are counted per run in the SDK, tokens
              from LLM calls, and repeated calls from tool calls with the same tool name and the same arguments (key order ignored).
              Unpriced models don&apos;t count toward budgets. To stop one run, open it and choose <b>Stop run</b>.
            </p>
          </Card>
        </>
      )}
    </>
  );
}
