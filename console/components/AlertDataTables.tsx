'use client';

import Link from 'next/link';
import { ChatIcon, LinkIcon, MailIcon } from '@/components/Icons';
import { TanStackDataTable } from '@/components/TanStackDataTable';
import { ChannelActions, IncidentActions } from '@/app/alerts/AlertForms';
import { CHANNEL_KINDS, deliverySummary, incidentStatusLabel, type AlertChannel, type AlertEvent } from '@/lib/alerting';
import { formatRelative, formatTime } from '@/lib/format';

export function AlertChannelsDataTable({ channels, canEdit }: { channels: AlertChannel[]; canEdit: boolean }) {
  return (
    <TanStackDataTable
      data={channels}
      rowKey={(channel) => channel.id}
      ariaLabel="Alert channels"
      columns={[
        { id: 'name', header: 'Name', accessor: (channel) => channel.name, cell: (channel) => <span className="truncate">{channel.name}</span> },
        {
          id: 'kind',
          header: 'Type',
          accessor: (channel) => channel.kind,
          cell: (channel) => (
            <span className="with-icon">
              {channel.kind === 'email' ? <MailIcon /> : channel.kind === 'webhook' ? <LinkIcon /> : <ChatIcon />}
              {CHANNEL_KINDS.find((kind) => kind.kind === channel.kind)?.label ?? channel.kind}
            </span>
          ),
        },
        { id: 'destination', header: 'Destination', accessor: (channel) => channel.target_display, cell: (channel) => <span className="mono truncate">{channel.target_display}</span> },
        {
          id: 'status',
          header: 'Status',
          accessor: (channel) => channel.enabled ? 'on' : 'paused',
          cell: (channel) => channel.enabled ? <span className="badge badge-ok"><span aria-hidden="true">✓</span> On</span> : <span className="badge"><span aria-hidden="true">–</span> Paused</span>,
        },
        ...(canEdit
          ? [{
              id: 'actions',
              header: 'Actions',
              accessor: () => '',
              kind: 'actions' as const,
              sortable: false,
              cell: (channel: AlertChannel) => <ChannelActions id={channel.id} name={channel.name} enabled={channel.enabled} />,
            }]
          : []),
      ]}
    />
  );
}

export function AlertEventsDataTable({ events, now }: { events: AlertEvent[]; now: number }) {
  return (
    <TanStackDataTable
      data={events}
      rowKey={(event) => event.id}
      ariaLabel="Alert groups"
      columns={[
        { id: 'fired_at', header: 'When', accessor: (event) => event.fired_at, cell: (event) => <span title={formatTime(event.fired_at)}>{formatRelative(event.fired_at, now)}</span> },
        {
          id: 'alert',
          header: 'Alert',
          accessor: (event) => event.summary,
          width: 'minmax(280px, 2fr)',
          cell: (event) => (
            <div className="data-grid-primary">
              <span>{event.summary}</span>
              {event.occurrences && event.occurrences > 1 ? <span className="badge" title={`First seen ${formatTime(event.first_fired_at ?? event.fired_at)}`}>{event.occurrences} occurrences</span> : null}
              {typeof event.details?.console_path === 'string' && event.details.console_path.startsWith('/') ? <Link href={event.details.console_path} className="sub">Open Evidence Map</Link> : null}
            </div>
          ),
        },
        {
          id: 'run',
          header: 'Run',
          accessor: (event) => event.trace_id ?? '',
          cell: (event) => event.trace_id ? <Link href={`/traces/${event.trace_id}`} className="mono">{event.trace_id.slice(0, 12)}…</Link> : <span className="sub">–</span>,
        },
        {
          id: 'status',
          header: 'Status',
          accessor: (event) => event.incident_status ?? 'open',
          cell: (event) => (
            <div className="data-grid-primary">
              <span className={`badge incident-status incident-status-${event.incident_status ?? 'open'}`}>{incidentStatusLabel(event.incident_status ?? 'open')}</span>
              {event.assigned_to ? <span className="sub">Assigned to {event.assigned_to}</span> : null}
            </div>
          ),
        },
        {
          id: 'delivery',
          header: 'Delivery',
          accessor: (event) => deliverySummary(event.delivery).text,
          cell: (event) => {
            const delivery = deliverySummary(event.delivery);
            return <span className={delivery.ok ? 'badge badge-ok' : 'badge badge-warn'}><span aria-hidden="true">{delivery.ok ? '✓' : '!'}</span> {delivery.text}</span>;
          },
        },
        {
          id: 'review',
          header: 'Review',
          accessor: (event) => event.incident_id ?? '',
          kind: 'actions',
          sortable: false,
          cell: (event) => event.incident_id ? <IncidentActions id={event.incident_id} status={event.incident_status ?? 'open'} /> : <span className="sub">Unavailable</span>,
        },
      ]}
    />
  );
}
