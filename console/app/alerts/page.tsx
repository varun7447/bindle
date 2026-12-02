import Link from 'next/link';
import { Card } from '@heroui/react';
import { BellIcon, HistoryIcon, SendIcon, SlidersIcon } from '@/components/Icons';
import { AlertChannelsDataTable, AlertEventsDataTable } from '@/components/AlertDataTables';
import { ApiErrorPanel, Help, settle } from '@/components/ui';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { WINDOWS, asWindow, one } from '@/lib/ids';
import { NewChannelForm, NewRuleForm, RuleRow } from './AlertForms';
import { PageHeader } from '@/components/PageHeader';

export const dynamic = 'force-dynamic';

function alertPageItems(page: number, totalPages: number): Array<number | '…'> {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, '…', totalPages];
  if (page >= totalPages - 3) return [1, '…', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  return [1, '…', page - 1, page, page + 1, '…', totalPages];
}

export default async function AlertsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession('/alerts');
  const sp = await searchParams;
  const range = asWindow(one(sp.window));
  const requestedPage = Number(one(sp.page));
  const page = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const [me, rules, channels, events, features] = await Promise.all([
    settle(api.me()),
    settle(api.alertRules()),
    settle(api.alertChannels()),
    settle(api.alertEvents(range, page)),
    settle(api.features()),
  ]);
  const canEdit = me.ok && me.data.can_manage_keys;
  const now = Date.now();
  const noChannels = channels.ok && channels.data.channels.filter((c) => c.enabled).length === 0;
  const eventTotal = events.ok ? events.data.total ?? events.data.events.length : 0;
  const eventPageSize = events.ok ? events.data.page_size ?? 10 : 10;
  const eventPage = events.ok ? events.data.page ?? page : page;
  const eventPages = Math.max(1, Math.ceil(eventTotal / eventPageSize));
  const eventStart = eventTotal === 0 ? 0 : (eventPage - 1) * eventPageSize + 1;
  const eventEnd = Math.min(eventPage * eventPageSize, eventTotal);
  const enabledRules = rules.ok ? rules.data.rules.filter((r) => r.enabled).length : 0;
  const enabledChannels = channels.ok ? channels.data.channels.filter((c) => c.enabled).length : 0;

  return (
    <>
      <PageHeader
        icon={<BellIcon />}
        eyebrow="Operations"
        title="Alerts"
        description="Rules detect recurring risk; alert groups keep the queue actionable and link directly to the evidence."
      />
      {!rules.ok ? (
        <ApiErrorPanel error={rules.error} />
      ) : (
        <div className="stack">
          <div className="workspace-page">
          {!canEdit ? (
            <div className="notice" role="note">
              <span aria-hidden="true">ⓘ</span>
              <div>Only owners and admins can change alerts.</div>
            </div>
          ) : null}
          {noChannels ? (
            <div className="notice notice-warn" role="note">
              <span aria-hidden="true">⚠</span>
              <div>Rules are on, but alerts have nowhere to go yet. Add a Slack, webhook or email channel below.</div>
            </div>
          ) : null}

          <Card className={`alert-posture heroui-alert-card ${noChannels ? 'alert-posture-warning' : 'alert-posture-ready'}`} variant="secondary" aria-label="Alert posture">
            <div className="alert-posture-copy">
              <span className="eyebrow">{noChannels ? 'Action required' : 'Alerting posture'}</span>
              <h2>{noChannels ? 'Rules are detecting risk, but delivery is not configured.' : 'Alerting is active and ready to notify.'}</h2>
              <p>{noChannels ? 'Add at least one channel so important failures reach the team that owns them.' : 'Bindle checks enabled rules every minute and groups repeated signals into actionable incidents.'}</p>
            </div>
            <div className="alert-posture-metrics">
              <div><b>{enabledRules}</b><span>Active rules</span></div>
              <div><b>{enabledChannels}</b><span>Channels ready</span></div>
              <div><b>{eventTotal}</b><span>Groups · {range}</span></div>
            </div>
          </Card>

          <Card className="panel alert-section heroui-alert-card" variant="default">
            <section aria-labelledby="rules-h">
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <h2 id="rules-h" className="h-icon"><SlidersIcon />Detection rules <Help>Rules are checked on a schedule and create an alert group when a recurring failure or risk pattern is detected.</Help></h2>
                <div className="sub">Define the signals that deserve attention. Edit a rule only when you need to change its threshold or schedule.</div>
              </div>
              {canEdit && rules.data.rules.length > 0 ? (
                <NewRuleForm features={features.ok ? features.data.features : []} placement="header" />
              ) : null}
            </div>
            <div className="alert-rule-list">
              {rules.data.rules.length === 0 ? <div className="empty">No rules.</div> : null}
              {rules.data.rules.map((r) => (
                <RuleRow key={r.id} rule={r} canEdit={canEdit} />
              ))}
              {canEdit && rules.data.rules.length === 0 ? <NewRuleForm features={features.ok ? features.data.features : []} empty /> : null}
            </div>
            </section>
          </Card>

          <Card className="panel alert-section heroui-alert-card" variant="default">
            <section aria-labelledby="channels-h">
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <h2 id="channels-h" className="h-icon"><SendIcon />Delivery channels <Help>Channels are destinations for alert notifications. Bindle stores the delivery status, not the alert payload.</Help></h2>
                <div className="sub">Connect the places where your team handles operational signals.</div>
              </div>
              {canEdit && channels.ok && channels.data.channels.length > 0 ? <NewChannelForm placement="header" /> : null}
            </div>
            {!channels.ok ? (
              <ApiErrorPanel error={channels.error} />
            ) : (
              <div className="alert-channel-content">
                {channels.data.channels.length === 0 ? (
                  canEdit ? <NewChannelForm empty /> : <div className="empty">No channels yet. Ask an owner or admin to add a delivery destination.</div>
                ) : (
                  <>
                    <AlertChannelsDataTable channels={channels.data.channels} canEdit={canEdit} />
                  </>
                )}
              </div>
            )}
            </section>
          </Card>

          <Card className="panel alert-section alert-history-section heroui-alert-card" variant="default">
            <section aria-labelledby="history-h">
            <div className="section-title">
              <div>
                <h2 id="history-h" className="h-icon"><HistoryIcon />Alert history <Help>Repeated alerts with the same rule and summary are grouped so the queue stays actionable.</Help></h2>
                <div className="sub">Investigate what fired recently and move from signal to evidence.</div>
              </div>
              <nav className="seg" aria-label="Recent alert window">
                {WINDOWS.map((w) => (
                  <Link key={w} href={`/alerts?window=${w}&page=1`} aria-current={w === range ? 'true' : undefined}>
                    {w}
                  </Link>
                ))}
              </nav>
            </div>
            {!events.ok ? (
              <ApiErrorPanel error={events.error} />
            ) : events.data.events.length === 0 ? (
              <div className="empty">Nothing fired in the last {range}.</div>
            ) : (
              <>
                <AlertEventsDataTable events={events.data.events.slice(0, eventPageSize)} now={now} />
                <div className="history-footer">
                  <div className="history-meta" aria-live="polite">
                    Showing {eventStart}–{eventEnd} of {eventTotal} alert groups · Page {eventPage} of {eventPages}
                  </div>
                  {eventTotal > eventPageSize ? (
                    <nav className="pagination" aria-label="Alert history pages">
                      {eventPage > 1 ? (
                        <Link href={`/alerts?window=${range}&page=${eventPage - 1}`} scroll={false}>Previous</Link>
                      ) : (
                        <span className="pagination-disabled">Previous</span>
                      )}
                      <span className="pagination-pages">
                        {alertPageItems(eventPage, eventPages).map((item, i) =>
                          item === '…' ? (
                            <span key={`ellipsis-${i}`} className="pagination-ellipsis" aria-hidden="true">…</span>
                          ) : (
                            <Link
                              key={item}
                              href={`/alerts?window=${range}&page=${item}`}
                              scroll={false}
                              aria-current={item === eventPage ? 'page' : undefined}
                              aria-label={`Alert page ${item}`}
                            >
                              {item}
                            </Link>
                          ),
                        )}
                      </span>
                      {eventPage < eventPages ? (
                        <Link href={`/alerts?window=${range}&page=${eventPage + 1}`} scroll={false}>Next</Link>
                      ) : (
                        <span className="pagination-disabled">Next</span>
                      )}
                    </nav>
                  ) : null}
                </div>
              </>
            )}
            </section>
          </Card>
          </div>
        </div>
      )}
    </>
  );
}
