import Link from 'next/link';
import { Button, Checkbox, Input, ListBox, Select } from '@heroui/react';
import { SearchIcon } from '@/components/Icons';
import { RunsTabs } from '@/components/RunsTabs';
import { ApiErrorPanel, KindChip, StatusBadge, settle } from '@/components/ui';
import { AddTracesToDataset } from '@/app/evals/Forms';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatRelative, formatTime } from '@/lib/format';
import { WINDOWS, asWindow, one } from '@/lib/ids';
import { segments } from '@/lib/search';
import { PageHeader } from '@/components/PageHeader';
import { EmptyState, FilterBar } from '@/components/DesignSystem';

export const dynamic = 'force-dynamic';

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession('/search');
  const sp = await searchParams;
  const q = (one(sp.q) ?? '').trim().slice(0, 200);
  const window = asWindow(one(sp.range) ?? '7d');
  const agent = one(sp.agent)?.trim() || undefined;
  const failed = one(sp.failed) === '1';
  const [res, datasets] = q
    ? await Promise.all([settle(api.search({ q, window, agent, status: failed ? 'failure' : undefined })), settle(api.datasets())])
    : [undefined, undefined];
  const now = Date.now();

  return (
    <div className="operations-page">
      <PageHeader
        icon={<SearchIcon />}
        eyebrow="Operations"
        title="Search"
        description={
          <>
            Find runs by what was said, what a tool returned, or the error. Redacted values stay redacted.{' '}
            <Link href="/assistant">Ask evidence →</Link>
          </>
        }
        meta={<RunsTabs current="/search" />}
      />
      <FilterBar>
        <form className="filters" method="get" action="/search" role="search">
          <Input name="q" defaultValue={q} placeholder='e.g. chargeback, "order not found", timeout -retry' aria-label="Search" className="search-query-input" maxLength={200} autoFocus variant="secondary" />
          <Select name="range" defaultSelectedKey={window} aria-label="Time range" variant="secondary">
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover><ListBox>
              {WINDOWS.map((w) => <ListBox.Item key={w} id={w} textValue={`Last ${w}`}>Last {w}<ListBox.ItemIndicator /></ListBox.Item>)}
            </ListBox></Select.Popover>
          </Select>
          <Input name="agent" placeholder="Agent" defaultValue={agent ?? ''} aria-label="Agent" maxLength={256} variant="secondary" />
          <Checkbox name="failed" value="1" defaultSelected={failed} variant="secondary">
            <Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>Failed steps only</Checkbox.Content>
          </Checkbox>
          <Button type="submit" variant="primary">Search</Button>
        </form>
      </FilterBar>
      {!q ? (
        <EmptyState
          icon={<SearchIcon />}
          title="Search your runs"
          description={<>Search prompts, answers, tool results and errors across runs. Use quotes for a phrase and <code>-word</code> to exclude.</>}
        />
      ) : !res!.ok ? (
        <ApiErrorPanel error={res!.error} />
      ) : res!.data.hits.length === 0 ? (
        <EmptyState
          icon={<SearchIcon />}
          title="No matching runs"
          description={`No runs match “${q}” in the ${window === '24h' ? 'last 24 hours' : `last ${window}`}.`}
        />
      ) : (
        <section className="bindle-surface bindle-surface-flush">
          <div className="section-title">
            <h2>
              {res!.data.hits.length} run{res!.data.hits.length === 1 ? '' : 's'}
              {res!.data.hits.length === 50 ? ' (best 50)' : ''}
            </h2>
            {datasets?.ok ? (
              <AddTracesToDataset traceIds={res!.data.hits.map((h) => h.trace_id)} datasets={datasets.data.datasets.map((d) => ({ id: d.id, name: d.name }))} />
            ) : null}
          </div>
          <ul className="hits">
            {res!.data.hits.map((h) => (
              <li key={h.trace_id}>
                <div className="hit-head">
                  <KindChip type={h.step_type} />
                  <StatusBadge status={h.status} />
                  <Link href={`/traces/${h.trace_id}?step=${h.step_id}`}>
                    <b>{h.step_name}</b>
                  </Link>
                  <span className="sub">
                    {h.agent || 'Unnamed agent'}
                    {h.agent_version ? ` · ${h.agent_version}` : ''} · <span title={formatTime(h.start)}>{formatRelative(h.start, now)}</span>
                    {h.session_id ? (
                      <>
                        {' · '}
                        <Link href={`/sessions/${encodeURIComponent(h.session_id)}`}>conversation</Link>
                      </>
                    ) : null}
                  </span>
                </div>
                {h.snippet ? (
                  <div className="hit-snippet">
                    <span className="sub">{h.field}: </span>
                    {segments(h.snippet).map((s, i) => (s.match ? <mark key={i}>{s.text}</mark> : <span key={i}>{s.text}</span>))}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
