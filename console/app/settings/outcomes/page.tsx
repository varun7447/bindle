import { notFound } from 'next/navigation';
import { Card, Table } from '@heroui/react';
import { ApiErrorPanel, settle } from '@/components/ui';
import { ConsoleTable } from '@/components/ConsoleTable';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatRelative } from '@/lib/format';
import { eventState, gradingOn, outcomeLabel } from '@/lib/grading';
import { CreateEndpointForm, RevokeEndpointForm, SettingsForm } from './Forms';

export const dynamic = 'force-dynamic';

const STATUS_BADGE = {
  pending: { cls: 'badge badge-warn', icon: '…', text: 'Pending' },
  matched: { cls: 'badge badge-ok', icon: '✓', text: 'Matched' },
  unmatched: { cls: 'badge badge-failed', icon: '✕', text: 'Unmatched' },
} as const;

// Settings → Outcomes (feature outcome_grading): reversal outcomes, signed
// webhook endpoints, and the events business systems reported.
export default async function OutcomesSettingsPage() {
  await requireSession('/settings/outcomes');
  const features = await settle(api.features());
  if (!features.ok || !gradingOn(features.data.features)) notFound();
  const [me, settings, endpoints, events] = await Promise.all([
    settle(api.me()),
    settle(api.outcomeSettings()),
    settle(api.outcomeEndpoints()),
    settle(api.outcomeEvents()),
  ]);
  const canManage = me.ok && me.data.can_manage_keys;
  const ingestUrl = (process.env.BINDLE_PUBLIC_INGEST_URL ?? '').replace(/\/+$/, '') || '<your Bindle ingest URL>';
  const evs = events.ok ? events.data.events : [];
  const unmatched = evs.filter((e) => e.status === 'unmatched').length;
  const now = Date.now();

  return (
    <>
      <div className="section-intro">
        <div className="outcomes-intro">
          <span className="eyebrow">Business outcomes</span>
          <h2>Connect agent runs to what happened next.</h2>
          <p className="sub">
            Business systems can report a ticket reopening or refund reversal without knowing the trace ID. The agent correlates the run with{' '}
            <code>bindle.correlate(&quot;ticket_id&quot;, id)</code>; only a hash of the value is stored.
          </p>
        </div>
      </div>
      <div className="stack">
        <Card className="settings-surface-card" variant="default" aria-labelledby="rev-h">
          <div className="section-title">
            <div>
              <h2 id="rev-h">Reversal policy</h2>
              <p className="sub">Define the business events that turn a successful run into a reversed outcome.</p>
            </div>
            <span className="badge badge-accent">Policy</span>
          </div>
          {!settings.ok ? (
            <ApiErrorPanel error={settings.error} />
          ) : (
            <SettingsForm reversals={settings.data.reversal_outcomes} pendingHours={settings.data.pending_hours} canManage={canManage} />
          )}
        </Card>

        <Card className="settings-surface-card" variant="default" aria-labelledby="send-h">
          <div className="section-title">
            <div>
              <h2 id="send-h">Send an outcome event</h2>
              <p className="sub">Use an ingest key from your business system to report a business outcome.</p>
            </div>
            <span className="badge">API</span>
          </div>
          <div className="code-label">Using an ingest key</div>
          <pre className="code outcome-code">{`curl -X POST ${ingestUrl}/v1/outcome-events \\
  -H "Authorization: Bearer $BINDLE_API_KEY" -H "Content-Type: application/json" \\
  -d '{"correlation": {"ticket_id": "T-123"}, "name": "ticket_reopened", "success": false}'`}</pre>
        </Card>

        <Card className="settings-surface-card settings-surface-card-flush" variant="default" aria-labelledby="webhooks-h">
          <div className="section-title settings-resource-header">
            <div>
              <h2 id="webhooks-h">Signed webhook endpoints</h2>
              <p className="sub">Receive signed outcome events without storing a Bindle ingest key in the source system.</p>
            </div>
            {canManage ? <CreateEndpointForm ingestUrl={ingestUrl} /> : null}
          </div>
          {!endpoints.ok ? (
            <div style={{ padding: 18 }}>
              <ApiErrorPanel error={endpoints.error} />
            </div>
          ) : endpoints.data.endpoints.length === 0 ? (
            <div className="empty">No webhook endpoints yet. Create one to receive signed outcome events.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <ConsoleTable ariaLabel="Signed webhook endpoints">
                <Table.Header>
                  <Table.Column isRowHeader>Endpoint</Table.Column>
                  <Table.Column>Created</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column>Actions</Table.Column>
                </Table.Header>
                <Table.Body>
                  {endpoints.data.endpoints.map((e) => (
                    <Table.Row key={e.id} id={e.id}>
                      <Table.Cell>
                        <b>{e.name}</b>
                        <div className="sub mono">/v1/outcome-events/webhook/{e.id}</div>
                      </Table.Cell>
                      <Table.Cell>{formatRelative(e.created_at, now)}</Table.Cell>
                      <Table.Cell>{e.revoked_at ? <span className="badge">Revoked</span> : <span className="badge badge-ok">✓ Active</span>}</Table.Cell>
                      <Table.Cell>{canManage && !e.revoked_at ? <RevokeEndpointForm id={e.id} /> : null}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </ConsoleTable>
            </div>
          )}
        </Card>

        <Card className="settings-surface-card settings-surface-card-flush" variant="default" aria-labelledby="events-h">
          <div className="section-title">
            <div>
              <h2 id="events-h">Recent events</h2>
              <p className="sub">The latest business signals received by this workspace.</p>
            </div>
            <span className="badge">Last 100</span>
          </div>
          {!events.ok ? (
            <div style={{ padding: 18 }}>
              <ApiErrorPanel error={events.error} />
            </div>
          ) : evs.length === 0 ? (
            <div className="empty">No events yet.</div>
          ) : (
            <>
              <div className="outcome-metrics" aria-label="Outcome event summary">
                <div><span className="metric-label">Received</span><strong>{evs.length}</strong></div>
                <div><span className="metric-label">Matched</span><strong className="metric-good">{evs.filter((e) => e.status === 'matched').length}</strong></div>
                <div><span className="metric-label">Unmatched</span><strong className={unmatched > 0 ? 'metric-warn' : ''}>{unmatched}</strong></div>
              </div>
              <div style={{ overflowX: 'auto' }}>
              <ConsoleTable ariaLabel="Recent outcome events">
                <Table.Header>
                  <Table.Column isRowHeader>Outcome</Table.Column>
                  <Table.Column>Correlation</Table.Column>
                  <Table.Column>Received</Table.Column>
                  <Table.Column>Status</Table.Column>
                </Table.Header>
                <Table.Body>
                  {evs.map((e) => {
                    const b = STATUS_BADGE[e.status];
                    return (
                      <Table.Row key={e.id} id={e.id}>
                        <Table.Cell>
                          <b>{outcomeLabel(e.name)}</b> {e.success ? '' : <span className="sub">(failed)</span>}
                          {e.comment ? <div className="sub">{e.comment}</div> : null}
                        </Table.Cell>
                        <Table.Cell className="mono">{e.correlation_keys.join(', ')}</Table.Cell>
                        <Table.Cell>
                          {formatRelative(e.received_at, now)}
                          <div className="sub">{e.source === 'webhook' ? 'webhook' : 'API'}</div>
                        </Table.Cell>
                        <Table.Cell>
                          <span className={b.cls}>
                            <span aria-hidden="true">{b.icon}</span> {b.text}
                          </span>
                          <div className="sub">{eventState(e, now)}</div>
                          {e.matched_traces.slice(0, 3).map((t) => (
                            <div key={t} className="sub">
                              <a href={`/traces/${t}`}>
                                <code>{t.slice(0, 12)}…</code>
                              </a>
                            </div>
                          ))}
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </ConsoleTable>
              </div>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
