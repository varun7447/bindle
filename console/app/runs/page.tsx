import { Button, Card, Input, Label, ListBox, Select } from '@heroui/react';
import { RunsTabs } from '@/components/RunsTabs';
import { CheckCircleIcon, LayersIcon, RunsIcon, XCircleIcon } from '@/components/Icons';
import { ApiErrorPanel, RunsTable, settle } from '@/components/ui';
import { api } from '@/lib/api';
import { WINDOWS, WINDOW_MS, asWindow, one } from '@/lib/ids';
import { requireSession } from '@/lib/auth';
import { PageHeader } from '@/components/PageHeader';
import { FilterBar } from '@/components/DesignSystem';
import { RouteButton } from '@/components/RouteButton';

type SP = Record<string, string | string[] | undefined>;

const STATUSES = [
  { value: '', label: 'All', icon: LayersIcon },
  { value: 'failed', label: 'Failed', icon: XCircleIcon },
  { value: 'ok', label: 'OK', icon: CheckCircleIcon },
];

function hrefWith(base: Record<string, string | undefined>, extra: Record<string, string | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...base, ...extra })) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `/runs?${s}` : '/runs';
}

export default async function RunsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireSession('/runs');
  const sp = await searchParams;
  const range = asWindow(one(sp.range));
  const status = ['failed', 'ok'].includes(one(sp.status) ?? '') ? one(sp.status) : undefined;
  const agent = one(sp.agent)?.trim().slice(0, 256) || undefined;
  const environment = one(sp.environment)?.trim().slice(0, 256) || undefined;
  const cursor = one(sp.cursor) || undefined;
  // "to" is pinned for the whole pagination session so pages don't shift as new runs arrive.
  const toParam = one(sp.to);
  const to = toParam && !Number.isNaN(Date.parse(toParam)) ? new Date(toParam) : new Date();
  const from = new Date(to.getTime() - WINDOW_MS[range]);
  const filters = { range: range === '24h' ? undefined : range, status, agent, environment };

  const res = await settle(
    api.runs({ from: from.toISOString(), to: to.toISOString(), status, agent, environment, cursor, limit: '50' }),
  );

  return (
    <div className="operations-page">
      <PageHeader
        icon={<RunsIcon />}
        eyebrow="Operations"
        title="Runs"
        description="Every execution of your agents. Open one to see what happened, step by step."
        meta={<RunsTabs current="/runs" />}
      />
      <FilterBar className="runs-filter-card heroui-operations-card">
      <div className="filters runs-filter-layout">
        <div className="runs-status-tabs" role="group" aria-label="Status">
          {STATUSES.map(({ value, label, icon: Icon }) => (
            <RouteButton
              key={value}
              href={hrefWith(filters, { status: value || undefined })}
              variant={(status ?? '') === value ? 'primary' : 'secondary'}
              size="sm"
              aria-current={(status ?? '') === value ? 'true' : undefined}
            >
              <Icon />
              {label}
            </RouteButton>
          ))}
        </div>
        <form className="filters" style={{ margin: 0 }} method="get" action="/runs" aria-label="Filter runs">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <Select className="compact-filter-select" name="range" defaultSelectedKey={range} aria-label="Time range" variant="secondary">
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover className="runs-select-popover"><ListBox>
              {WINDOWS.map((w) => (
                <ListBox.Item key={w} id={w} textValue={`Last ${w}`}>
                  <Label>Last {w}</Label>
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox></Select.Popover>
          </Select>
          <Input name="agent" placeholder="Agent" defaultValue={agent ?? ''} aria-label="Agent" maxLength={256} variant="secondary" />
          <Input name="environment" placeholder="Environment" defaultValue={environment ?? ''} aria-label="Environment" maxLength={256} variant="secondary" />
          <Button type="submit" size="sm" variant="primary" className="runs-apply-button">Apply</Button>
          {status || agent || environment || range !== '24h' ? (
            <RouteButton href="/runs" variant="outline" size="sm" className="runs-clear-button">Clear filters</RouteButton>
          ) : null}
        </form>
      </div>
      </FilterBar>

      <Card className="bindle-card-flush heroui-operations-card" variant="default">
        {!res.ok ? (
          <ApiErrorPanel error={res.error} />
        ) : (
          <>
            <RunsTable runs={res.data.runs} now={Date.now()} />
            <div className="filters" style={{ padding: '12px 18px', margin: 0, justifyContent: 'flex-end', borderTop: '1px solid var(--border)' }}>
              {cursor ? (
                  <RouteButton variant="secondary" size="sm" href={hrefWith(filters, {})}>
                  ← Newest
                  </RouteButton>
              ) : null}
              {res.data.next_cursor ? (
                <RouteButton variant="secondary" size="sm" href={hrefWith(filters, { cursor: res.data.next_cursor, to: to.toISOString() })}>
                  Older →
                </RouteButton>
              ) : null}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
