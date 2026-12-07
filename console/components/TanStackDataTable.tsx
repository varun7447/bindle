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
import { Button, Label, ListBox, Select, Table, type SortDescriptor } from '@heroui/react';
import { useMemo, useState, type ReactNode } from 'react';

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
  getRowClassName,
  ariaLabel,
  empty = 'No records.',
  showCollectionToolbar = true,
  pageSize: initialPageSize = 25,
}: {
  data: T[];
  columns: TanStackDataTableColumn<T>[];
  rowKey: (row: T) => string;
  getRowClassName?: (row: T) => string | undefined;
  ariaLabel: string;
  empty?: ReactNode;
  showCollectionToolbar?: boolean;
  pageSize?: number;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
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

  const pageCount = Math.max(1, Math.ceil(allRows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const rows = allRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const sortDescriptor: SortDescriptor | undefined = sorting[0]
    ? {
        column: sorting[0].id,
        direction: sorting[0].desc ? 'descending' : 'ascending',
      }
    : undefined;

  return (
    <div className="data-grid-shell heroui-data-table-shell">
      {showCollectionToolbar ? (
        <div className="data-grid-toolbar">
          <div className="data-grid-toolbar-summary">
            <strong>{allRows.length} {allRows.length === 1 ? 'record' : 'records'}</strong>
          </div>
          <Select
            aria-label="Rows per page"
            className="data-grid-page-size-select"
            selectedKey={String(pageSize)}
            onSelectionChange={(key) => {
              if (key == null) return;
              setPageSize(Number(key));
              setPage(1);
            }}
            variant="secondary"
          >
            <Label>Rows</Label>
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover className="data-grid-page-size-popover">
              <ListBox>
                {[10, 25, 50].map((size) => (
                  <ListBox.Item key={size} id={String(size)} textValue={String(size)}>
                    {size}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </div>
      ) : null}
      <Table className="data-grid-table" variant="secondary">
        <Table.ScrollContainer>
          <Table.Content
            aria-label={ariaLabel}
            className="data-grid-table-content"
            sortDescriptor={sortDescriptor}
            onSortChange={(next) => {
              setSorting([{
                id: String(next.column),
                desc: next.direction === 'descending',
              }]);
              setPage(1);
            }}
          >
            <Table.Header>
              {table.getHeaderGroups()[0]!.headers.map((header, index) => {
                const definition = columnById.get(header.column.id);
                const sortable = definition?.sortable !== false && definition?.kind !== 'actions';
                return (
                  <Table.Column
                    key={header.id}
                    id={header.column.id}
                    isRowHeader={index === 0}
                    allowsSorting={sortable}
                    className={definition?.align === 'right' ? 'num' : undefined}
                    style={definition?.width ? { width: definition.width } : undefined}
                  >
                    {sortable ? (
                      ({ sortDirection }) => (
                        <Table.SortableColumnHeader sortDirection={sortDirection}>
                          {flexRender(header.column.columnDef.header, header.getContext())}
                        </Table.SortableColumnHeader>
                      )
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                  </Table.Column>
                );
              })}
            </Table.Header>
            <Table.Body>
              {rows.map((row) => (
                <Table.Row
                  key={row.id}
                  id={row.id}
                  className={getRowClassName?.(row.original)}
                >
                  {row.getAllCells().map((cell) => {
                    const definition = columnById.get(cell.column.id);
                    return (
                      <Table.Cell
                        key={cell.id}
                        className={`${definition?.align === 'right' ? 'num' : ''} ${definition?.kind === 'actions' ? 'data-grid-cell-actions' : ''}`.trim()}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </Table.Cell>
                    );
                  })}
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
      {pageCount > 1 ? (
        <div className="data-grid-collection-footer">
          <span className="sub">
            Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, allRows.length)} of {allRows.length}
          </span>
          <nav className="pagination" aria-label={`${ariaLabel} pages`}>
            <Button
              size="sm"
              variant="secondary"
              isDisabled={currentPage === 1}
              onPress={() => setPage((value) => Math.max(1, value - 1))}
            >
              Previous
            </Button>
            <span className="pagination-current" aria-current="page">
              Page {currentPage} of {pageCount}
            </span>
            <Button
              size="sm"
              variant="secondary"
              isDisabled={currentPage === pageCount}
              onPress={() => setPage((value) => Math.min(pageCount, value + 1))}
            >
              Next
            </Button>
          </nav>
        </div>
      ) : null}
    </div>
  );
}
