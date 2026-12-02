'use client';

import {
  createColumnHelper,
  createSortedRowModel,
  flexRender,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type RowData,
  type SortingState,
} from '@tanstack/react-table';
import { useMemo, useRef, useState, type ReactNode } from 'react';

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  columnMeta: {} as { align?: 'left' | 'right'; width?: string },
});

export type TanStackDataTableColumn<T> = {
  id: string;
  header: ReactNode;
  accessor: (row: T) => unknown;
  cell?: (row: T) => ReactNode;
  align?: 'left' | 'right';
  width?: string;
  kind?: 'data' | 'actions';
  sortable?: boolean;
};

export function TanStackDataTable<T extends RowData>({
  data,
  columns,
  rowKey,
  ariaLabel,
  empty = 'No records.',
}: {
  data: T[];
  columns: TanStackDataTableColumn<T>[];
  rowKey: (row: T) => string;
  ariaLabel: string;
  empty?: ReactNode;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const parentRef = useRef<HTMLDivElement>(null);
  const helper = useMemo(() => createColumnHelper<typeof features, T>(), []);
  const columnById = useMemo(() => new Map(columns.map((column) => [column.id, column])), [columns]);
  const definitions = useMemo(
    () =>
      helper.columns(
        columns.map((column) =>
          helper.accessor((row) => column.accessor(row), {
            id: column.id,
            header: () => column.header,
            meta: { align: column.align, width: column.width },
            cell: ({ row }) => {
              const definition = columnById.get(column.id);
              return definition?.cell ? definition.cell(row.original) : String(definition?.accessor(row.original) ?? '—');
            },
          }),
        ),
      ),
    [columnById, columns, helper],
  );
  const table = useTable({
    features,
    data,
    columns: definitions,
    state: { sorting },
    onSortingChange: (updater) => {
      setSorting(updater);
      setPage(1);
    },
    getRowId: rowKey,
  });
  const allRows = table.getRowModel().rows;

  if (allRows.length === 0) return <div className="empty">{empty}</div>;

  const template = columns.map((column) => column.width ?? 'minmax(140px, 1fr)').join(' ');
  const pageCount = Math.max(1, Math.ceil(allRows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const rows = allRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="data-grid-shell">
      <div className="data-grid-toolbar">
        <div className="data-grid-toolbar-summary">
          <strong>{allRows.length} {allRows.length === 1 ? 'record' : 'records'}</strong>
        </div>
        <label className="data-grid-page-size">
          <span className="sub">Rows</span>
          <select
            value={pageSize}
            onChange={(event) => {
              setPageSize(Number(event.target.value));
              setPage(1);
            }}
            aria-label="Rows per page"
          >
            <option value="10">10</option>
            <option value="25">25</option>
            <option value="50">50</option>
          </select>
        </label>
      </div>
      <div
        ref={parentRef}
        className="data-grid-viewport data-grid-viewport-standard"
        style={{ maxHeight: allRows.length < pageSize ? 'none' : undefined }}
        role="table"
        aria-label={ariaLabel}
      >
        <div className="data-grid-min-width" style={{ minWidth: `max(100%, ${columns.length * 140}px)` }}>
          <div className="data-grid-header" role="row" style={{ gridTemplateColumns: template }}>
            {table.getHeaderGroups()[0]!.headers.map((header) => {
              const sorted = header.column.getIsSorted();
              const align = header.column.columnDef.meta?.align;
              const definition = columnById.get(header.column.id);
              const sortable = definition?.sortable !== false && definition?.kind !== 'actions';
              return (
                <div
                  key={header.id}
                  role="columnheader"
                  aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}
                  className={`${align === 'right' ? 'data-grid-cell num' : 'data-grid-cell'} ${definition?.kind === 'actions' ? 'data-grid-cell-actions' : ''}`.trim()}
                >
                  {sortable ? (
                    <button
                      type="button"
                      className="data-grid-sort"
                      onClick={header.column.getToggleSortingHandler()}
                      aria-label={`Sort by ${String(header.column.columnDef.header)}`}
                    >
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      <span className={`data-grid-sort-icon ${sorted ? 'is-sorted' : ''}`} aria-hidden="true">
                        {sorted === 'asc' ? '↑' : sorted === 'desc' ? '↓' : '↕'}
                      </span>
                    </button>
                  ) : (
                    flexRender(header.column.columnDef.header, header.getContext())
                  )}
                </div>
              );
            })}
          </div>
          <div className="data-grid-body" role="rowgroup">
            {rows.map((row) => (
              <div key={row.id} role="row" className="data-grid-row data-grid-row-static" style={{ gridTemplateColumns: template }}>
                {row.getAllCells().map((cell) => {
                  const align = cell.column.columnDef.meta?.align;
                  return (
                    <div
                      key={cell.id}
                      role="cell"
                      className={`${align === 'right' ? 'data-grid-cell num' : 'data-grid-cell'} data-grid-cell-${cell.column.id} ${columnById.get(cell.column.id)?.kind === 'actions' ? 'data-grid-cell-actions' : ''}`.trim()}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      {pageCount > 1 ? (
        <div className="data-grid-collection-footer">
          <span className="sub">
            Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, allRows.length)} of {allRows.length}
          </span>
          <nav className="pagination" aria-label={`${ariaLabel} pages`}>
            <button
              type="button"
              className="pagination-button"
              disabled={currentPage === 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              Previous
            </button>
            <span className="pagination-current" aria-current="page">
              Page {currentPage} of {pageCount}
            </span>
            <button
              type="button"
              className="pagination-button"
              disabled={currentPage === pageCount}
              onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
            >
              Next
            </button>
          </nav>
        </div>
      ) : null}
    </div>
  );
}
