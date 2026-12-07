'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Checkbox } from '@heroui/react';
import type { Scorer } from '@/lib/evals';
import { describeScorer } from '@/lib/evals';
import { TanStackDataTable } from '@/components/TanStackDataTable';
import { RouteButton } from '@/components/RouteButton';
import { CheckCircleIcon } from '@/components/Icons';
import { BulkCheckActions, EditCheckForm, NewCheckDialog } from './Forms';

function CheckHelp({ children }: { children: string }) {
  return (
    <span className="help" tabIndex={0} role="note" aria-label={children}>
      ?<span className="help-text">{children}</span>
    </span>
  );
}

function SelectCheckbox({
  selected,
  label,
  onChange,
}: {
  selected: boolean;
  label: string;
  onChange: (selected: boolean) => void;
}) {
  return (
    <span className="table-selection-checkbox">
      <Checkbox
        variant="secondary"
        isSelected={selected}
        onChange={onChange}
        aria-label={label}
      >
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
        </Checkbox.Content>
      </Checkbox>
    </span>
  );
}

export function ChecksHeaderActions({ agents, canEdit }: { agents: string[]; canEdit: boolean }) {
  return (
    <div className="checks-list-head-actions">
      <RouteButton href="/console-api/scorers/export" variant="secondary" size="sm" className="quality-action-button">
        Export
      </RouteButton>
      {canEdit ? (
        <NewCheckDialog
          agents={agents}
          trigger={(
            <Button type="button" size="sm" variant="primary" className="quality-action-button">
              Create check
            </Button>
          )}
        />
      ) : null}
    </div>
  );
}

export function ChecksWorkspace({ scorers, agents, canEdit }: { scorers: Scorer[]; agents: string[]; canEdit: boolean }) {
  const [selectedId, setSelectedId] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const visibleScorers = useMemo(() => scorers, [scorers]);
  const selected = scorers.find((scorer) => scorer.id === selectedId);
  const selectedVisibleIds = visibleScorers.filter((scorer) => selectedIds.has(scorer.id)).map((scorer) => scorer.id);
  const clearSelection = () => setSelectedIds(new Set());
  const openForEdit = (id: string) => {
    setSelectedId(id);
    setSelectedIds(new Set([id]));
  };
  const toggleSelection = (id: string, checked: boolean) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };
  const columns = useMemo(
    () => [
      {
        id: 'selection',
        header: '',
        accessor: () => '',
        width: '44px',
        cell: (scorer: Scorer) => (
          <SelectCheckbox
            selected={selectedIds.has(scorer.id)}
            label={`Select ${scorer.name}`}
            onChange={(checked) => toggleSelection(scorer.id, checked)}
          />
        ),
      },
      {
        id: 'check',
        header: 'Check',
        accessor: (scorer: Scorer) => scorer.name,
        width: 'minmax(220px, 1.35fr)',
        cell: (scorer: Scorer) => (
          <Button
            type="button"
            variant="ghost"
            className="check-table-name"
            onPress={() => openForEdit(scorer.id)}
            aria-haspopup="dialog"
            aria-label={`Open ${scorer.name} for editing`}
          >
            <strong>{scorer.name}</strong>
            <span>{scorer.kind}</span>
          </Button>
        ),
      },
      {
        id: 'rule',
        header: 'Rule',
        accessor: (scorer: Scorer) => describeScorer(scorer),
        width: 'minmax(260px, 1.7fr)',
        cell: (scorer: Scorer) => <span className="truncate">{describeScorer(scorer)}</span>,
      },
      {
        id: 'applies',
        header: 'Applies to',
        accessor: (scorer: Scorer) => scorer.agent || 'All agents',
        width: 'minmax(140px, .85fr)',
        cell: (scorer: Scorer) => <span>{scorer.agent || 'All agents'}</span>,
      },
      {
        id: 'status',
        header: 'Status',
        accessor: (scorer: Scorer) => (scorer.enabled ? 'Enabled' : 'Disabled'),
        width: '90px',
        cell: (scorer: Scorer) => (
          <span className={`check-status-pill ${scorer.enabled ? 'is-on' : 'is-off'}`}>
            {scorer.enabled ? 'Enabled' : 'Disabled'}
          </span>
        ),
      },
    ],
    [selectedIds],
  );

  useEffect(() => {
    if (selectedId && !visibleScorers.some((scorer) => scorer.id === selectedId)) {
      setSelectedId(visibleScorers[0]?.id ?? '');
    }
  }, [selectedId, visibleScorers]);

  useEffect(() => {
    const validIds = new Set(scorers.map((scorer) => scorer.id));
    setSelectedIds((current) => {
      const next = new Set([...current].filter((id) => validIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [scorers]);

  return (
    <div className="checks-workspace checks-workspace-list">
      <section className="checks-list-pane" aria-labelledby="checks-table-title">
        {canEdit && selectedVisibleIds.length > 0 ? (
          <BulkCheckActions
            ids={selectedVisibleIds}
            onClear={clearSelection}
            onEdit={selectedVisibleIds.length === 1 ? () => setSelectedId(selectedVisibleIds[0]!) : undefined}
          />
        ) : null}
        {scorers.length === 0 ? <div className="checks-empty">No checks yet.</div> : visibleScorers.length === 0 ? (
          <div className="checks-empty">No checks match this filter.</div>
        ) : (
          <TanStackDataTable
            data={visibleScorers}
            columns={columns}
            rowKey={(scorer) => scorer.id}
            getRowClassName={(scorer) => selectedIds.has(scorer.id) ? 'is-selected' : undefined}
            ariaLabel="Configured checks"
            showCollectionToolbar={false}
          />
        )}
      </section>

      {selected && canEdit ? (
        <Card className="check-edit-card" variant="secondary">
          <div className="check-edit-card-header">
            <div>
              <span className="review-section-label">Check configuration</span>
              <h3>Edit {selected.name}</h3>
              <p>Changes apply to future evaluations and do not rewrite existing results.</p>
            </div>
            <Button
              type="button"
              variant="tertiary"
              size="sm"
              className="quality-action-button"
              onPress={() => setSelectedId('')}
            >
              Close
            </Button>
          </div>
          <EditCheckForm scorer={selected} agents={agents} />
        </Card>
      ) : null}
    </div>
  );
}
