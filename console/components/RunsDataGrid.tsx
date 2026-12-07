'use client';

import Link from 'next/link';
import {
  createColumnHelper,
  createSortedRowModel,
  flexRender,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type SortingState,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useMemo, useRef, useState } from 'react';
import { Button } from '@heroui/react';
import { formatCost, formatDuration, formatRelative, formatTime } from '@/lib/format';
import type { Run } from '@/lib/types';

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  columnMeta: {} as { align?: 'left' | 'right' },
});
const columnHelper = createColumnHelper<typeof features, Run>();

function Status({ status }: { status: string }) {
  if (status === 'failed' || status === 'failure') {
    return <span className="badge badge-failed"><span aria-hidden="true">✕</span> Failed</span>;
  }
  if (status === 'ok' || status === 'success') {
    return <span className="badge badge-ok"><span aria-hidden="true">✓</span> OK</span>;
  }
  return <span className="badge"><span aria-hidden="true">?</span> Unknown</span>;
}

export function RunsDataGrid({ runs, now }: { runs: Run[]; now: number }) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const parentRef = useRef<HTMLDivElement>(null);

  const columns = useMemo(
    () =>
      columnHelper.columns([
      columnHelper.accessor('status', {
        header: 'Status',
        cell: ({ getValue }) => <Status status={String(getValue())} />,
      }),
      columnHelper.accessor('agent', {
        header: 'Agent',
        cell: ({ row }) => (
          <div className="data-grid-primary">
            <Link href={`/traces/${row.original.trace_id}`}>{row.original.agent || 'Unnamed agent'}</Link>
            {row.original.agent_version ? <span className="sub">{row.original.agent_version}</span> : null}
          </div>
        ),
      }),
      columnHelper.accessor('started_at', {
        header: 'Started',
        cell: ({ getValue }) => {
          const value = String(getValue());
          return <span title={formatTime(value)}>{formatRelative(value, now)}</span>;
        },
      }),
      columnHelper.accessor('duration_ms', {
        header: 'Duration',
        cell: ({ getValue }) => <span>{formatDuration(Number(getValue()))}</span>,
        meta: { align: 'right' },
      }),
      columnHelper.accessor('steps', {
        header: 'Steps',
        cell: ({ row }) => (
          <span>
            {row.original.steps}
            {row.original.failed_steps ? <span className="data-grid-critical"> · {row.original.failed_steps} failed</span> : null}
          </span>
        ),
        meta: { align: 'right' },
      }),
      columnHelper.accessor('cost_usd', {
        header: 'Cost',
        cell: ({ row }) => (
          <span title={row.original.cost_partial ? `${row.original.cost_unknown_steps} model step(s) have no known price` : undefined}>
            {formatCost(row.original.cost_usd, row.original.cost_partial)}
          </span>
        ),
        meta: { align: 'right' },
      }),
      columnHelper.accessor('environment', {
        header: 'Environment',
        cell: ({ getValue }) => String(getValue()) || <span className="sub">—</span>,
      }),
      columnHelper.accessor('trace_id', {
        header: 'Trace ID',
        cell: ({ row }) => (
          <Link
            href={`/traces/${row.original.trace_id}`}
            className="mono data-grid-trace-id"
            title={row.original.trace_id}
          >
            {row.original.trace_id}
          </Link>
        ),
      }),
    ]),
    [now],
  );

  const table = useTable({
    features,
    data: runs,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId: (row) => row.trace_id,
  });

  const rows = table.getRowModel().rows;
  const virtualize = rows.length > 100;
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 48,
    overscan: 8,
  });
  const virtualItems = virtualize ? virtualizer.getVirtualItems() : [];

  if (runs.length === 0) {
    return (
      <div className="data-grid-empty" role="status">
        <span className="data-grid-empty-icon" aria-hidden="true">⌁</span>
        <strong>No runs match these filters</strong>
        <span>Try a wider time range or clear one of the filters.</span>
      </div>
    );
  }

  return (
    <div className="data-grid-shell">
      <div className="data-grid-toolbar">
        <span className="sub">{runs.length} runs loaded · newest first from the server</span>
        <span className="sub">Select a column heading to sort</span>
      </div>
      <div ref={parentRef} className="data-grid-viewport" role="table" aria-label="Agent runs">
        <div className="data-grid-min-width">
          <div className="data-grid-header" role="row">
            {table.getHeaderGroups()[0]!.headers.map((header) => {
              const sorted = header.column.getIsSorted();
              const align = header.column.columnDef.meta?.align;
              return (
                <div key={header.id} role="columnheader" aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'} className={align === 'right' ? 'data-grid-cell num' : 'data-grid-cell'}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="data-grid-sort"
                    onPress={() => header.column.toggleSorting()}
                    aria-label={`Sort by ${String(header.column.columnDef.header)}`}
                  >
                    {flexRender(header.column.columnDef.header, header.getContext())}
                    <span className={`data-grid-sort-icon ${sorted ? 'is-sorted' : ''}`} aria-hidden="true">{sorted === 'asc' ? '↑' : sorted === 'desc' ? '↓' : '↕'}</span>
                  </Button>
                </div>
              );
            })}
          </div>
          <div className="data-grid-body" role="rowgroup" style={virtualize ? { height: virtualizer.getTotalSize() } : undefined}>
            {(virtualize ? virtualItems : rows.map((_, index) => ({ index, start: index * 48 }))).map((virtualRow) => {
              const row = rows[virtualRow.index]!;
              return (
                <div
                  key={row.id}
                  role="row"
                  className={`data-grid-row ${virtualize ? '' : 'data-grid-row-static'}`}
                  style={virtualize ? { transform: `translateY(${virtualRow.start}px)` } : undefined}
                >
                  {row.getAllCells().map((cell) => {
                    const align = cell.column.columnDef.meta?.align;
                    return (
                      <div key={cell.id} role="cell" className={align === 'right' ? 'data-grid-cell num' : 'data-grid-cell'}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
