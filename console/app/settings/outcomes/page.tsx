import { notFound } from 'next/navigation';
import { ApiErrorPanel, settle } from '@/components/ui';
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
        <section className="panel" aria-labelledby="rev-h">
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
        </section>

        <section className="panel" aria-labelledby="send-h">
          <div className="section-title">
            <div>
              <h2 id="send-h">Send an outcome event</h2>
              <p className="sub">Use an ingest key from your business system, or create a signed webhook endpoint.</p>
            </div>
            <span className="badge">API</span>
          </div>
          <div className="code-label">Using an ingest key</div>
          <pre className="code outcome-code">{`curl -X POST ${ingestUrl}/v1/outcome-events \\
  -H "Authorization: Bearer $BINDLE_API_KEY" -H "Content-Type: application/json" \\
  -d '{"correlation": {"ticket_id": "T-123"}, "name": "ticket_reopened", "success": false}'`}</pre>
          <div className="outcome-webhook">
            <div>
              <strong>Signed webhook</strong>
              <p className="sub">Useful when the source system should not store a Bindle key. Each event is idempotent and retried while its run may still be arriving.</p>
            </div>
            {canManage ? <CreateEndpointForm ingestUrl={ingestUrl} /> : null}
          </div>
          {!endpoints.ok ? (
            <ApiErrorPanel error={endpoints.error} />
          ) : endpoints.data.endpoints.length === 0 ? null : (
            <table style={{ marginTop: 12 }}>
              <thead>
                <tr>
                  <th>Endpoint</th>
                  <th>Created</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {endpoints.data.endpoints.map((e) => (
                  <tr key={e.id}>
                    <td>
                      <b>{e.name}</b>
                      <div className="sub mono">/v1/outcome-events/webhook/{e.id}</div>
                    </td>
                    <td>{formatRelative(e.created_at, now)}</td>
                    <td>{e.revoked_at ? <span className="badge">Revoked</span> : <span className="badge badge-ok">✓ Active</span>}</td>
                    <td>{canManage && !e.revoked_at ? <RevokeEndpointForm id={e.id} /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="panel panel-flush" aria-labelledby="events-h">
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
              <table>
                <thead>
                  <tr>
                    <th style={{ paddingLeft: 18 }}>Outcome</th>
                    <th>Correlation</th>
                    <th>Received</th>
                    <th style={{ paddingRight: 18 }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {evs.map((e) => {
                    const b = STATUS_BADGE[e.status];
                    return (
                      <tr key={e.id}>
                        <td style={{ paddingLeft: 18 }}>
                          <b>{outcomeLabel(e.name)}</b> {e.success ? '' : <span className="sub">(failed)</span>}
                          {e.comment ? <div className="sub">{e.comment}</div> : null}
                        </td>
                        <td className="mono">{e.correlation_keys.join(', ')}</td>
                        <td>
                          {formatRelative(e.received_at, now)}
                          <div className="sub">{e.source === 'webhook' ? 'webhook' : 'API'}</div>
                        </td>
                        <td style={{ paddingRight: 18 }}>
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
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
