import Link from 'next/link';
import { Button, Input, ListBox, Select } from '@heroui/react';
import { ChatIcon } from '@/components/Icons';
import { RunsTabs } from '@/components/RunsTabs';
import { ApiErrorPanel, settle } from '@/components/ui';
import { SessionsDataTable } from '@/components/DataTables';
import { PageHeader } from '@/components/PageHeader';
import { EmptyState } from '@/components/DesignSystem';
import { FilterBar } from '@/components/DesignSystem';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatCount } from '@/lib/format';
import { WINDOWS, asWindow, one } from '@/lib/ids';
import { problemHref } from '@/lib/outcomes';

export const dynamic = 'force-dynamic';

export default async function SessionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession('/sessions');
  const sp = await searchParams;
  const window = asWindow(one(sp.range) ?? '7d');
  const agent = one(sp.agent)?.trim() || undefined;
  const res = await settle(api.sessions(window, agent));
  const now = Date.now();

  return (
    <div className="operations-page">
      <PageHeader
        icon={<ChatIcon />}
        eyebrow="Operations"
        title="Sessions"
        description="Conversations: the runs that share a session ID, with how they ended and what users said."
        meta={<RunsTabs current="/sessions" />}
      />
      <FilterBar>
        <form className="filters" method="get" action="/sessions" aria-label="Filter sessions">
          <Select name="range" defaultSelectedKey={window} aria-label="Time range" variant="secondary">
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover><ListBox>
              {WINDOWS.map((w) => <ListBox.Item key={w} id={w} textValue={`Last ${w}`}>Last {w}<ListBox.ItemIndicator /></ListBox.Item>)}
            </ListBox></Select.Popover>
          </Select>
          <Input name="agent" placeholder="Agent" defaultValue={agent ?? ''} aria-label="Agent" maxLength={256} variant="secondary" />
          <Button type="submit" size="sm" variant="primary">Apply</Button>
        </form>
      </FilterBar>
      {!res.ok ? (
        <ApiErrorPanel error={res.error} />
      ) : res.data.sessions.length === 0 ? (
        <EmptyState
          icon={<ChatIcon />}
          title="No sessions in this period"
          description={
            <>
              Runs join a session when the agent sets one: <code>bindle.set_session(&quot;conversation-id&quot;)</code> or the framework&apos;s own session or conversation ID.
            </>
          }
        />
      ) : (
        <section className="bindle-surface bindle-surface-flush">
          {res.data.sessions.some((s) => (s.feedback?.negative ?? 0) > 0) ? (
            <div className="banner-detail" style={{ padding: '12px 18px 0' }}>
              {formatCount(res.data.sessions.filter((s) => (s.feedback?.negative ?? 0) > 0).length)} conversation(s) got a thumbs down.{' '}
              <Link href={problemHref({ kind: 'negative_feedback', ...(agent ? { agent } : {}), window })}>Add the disliked runs to a dataset →</Link>
            </div>
          ) : null}
          <SessionsDataTable sessions={res.data.sessions} now={now} />
        </section>
      )}
    </div>
  );
}
