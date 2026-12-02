'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Checkbox, Input } from '@heroui/react';
import type { Scorer } from '@/lib/evals';
import { describeScorer } from '@/lib/evals';
import { TanStackDataTable } from '@/components/TanStackDataTable';
import { RouteButton } from '@/components/RouteButton';
import { BulkCheckActions, CheckButtons, EditCheckForm, NewCheckDialog } from './Forms';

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
    <Checkbox
      variant="secondary"
      isSelected={selected}
      onChange={onChange}
      aria-label={label}
      className="table-selection-checkbox"
    >
      <Checkbox.Content>
        <Checkbox.Control>
          <Checkbox.Indicator />
        </Checkbox.Control>
      </Checkbox.Content>
    </Checkbox>
  );
}

export function ChecksHeaderActions({ agents, canEdit }: { agents: string[]; canEdit: boolean }) {
  const [creating, setCreating] = useState(false);

  return (
    <>
      <div className="checks-list-head-actions">
        <RouteButton href="/console-api/scorers/export" variant="secondary" size="sm" className="quality-action-button">
          Export
        </RouteButton>
        {canEdit ? (
          <Button size="sm" variant="primary" className="quality-action-button" onPress={() => setCreating(true)}>
            Create check
          </Button>
        ) : null}
      </div>
      {creating ? <NewCheckDialog agents={agents} onClose={() => setCreating(false)} /> : null}
    </>
  );
}

export function ChecksWorkspace({ scorers, agents, canEdit }: { scorers: Scorer[]; agents: string[]; canEdit: boolean }) {
  const [selectedId, setSelectedId] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | 'on' | 'off'>('all');
  const visibleScorers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return scorers.filter((scorer) => {
      const matchesQuery = !needle || `${scorer.name} ${describeScorer(scorer)} ${scorer.agent}`.toLowerCase().includes(needle);
      const matchesStatus = status === 'all' || (status === 'on' ? scorer.enabled : !scorer.enabled);
      return matchesQuery && matchesStatus;
    });
  }, [query, scorers, status]);
  const selected = scorers.find((scorer) => scorer.id === selectedId);
  const selectedVisibleIds = visibleScorers.filter((scorer) => selectedIds.has(scorer.id)).map((scorer) => scorer.id);
  const allVisibleSelected = visibleScorers.length > 0 && selectedVisibleIds.length === visibleScorers.length;
  const clearSelection = () => setSelectedIds(new Set());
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
        header: 'Select',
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
          <button
            type="button"
            className="check-table-name"
            onClick={() => {
              setSelectedId(scorer.id);
            }}
            aria-haspopup="dialog"
            aria-label={`Open ${scorer.name} for editing`}
          >
            <strong>{scorer.name}</strong>
            <span>{scorer.kind}</span>
          </button>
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
        accessor: (scorer: Scorer) => (scorer.enabled ? 'On' : 'Off'),
        width: '90px',
        cell: (scorer: Scorer) => (
          <span className={`check-status-pill ${scorer.enabled ? 'is-on' : 'is-off'}`}>
            {scorer.enabled ? 'On' : 'Off'}
          </span>
        ),
      },
      {
        id: 'actions',
        header: 'Actions',
        accessor: () => '',
        width: 'minmax(280px, 1fr)',
        kind: 'actions' as const,
        sortable: false,
        cell: (scorer: Scorer) => (
          <CheckButtons
            id={scorer.id}
            enabled={scorer.enabled}
            canEdit={canEdit}
            onEdit={() => setSelectedId(scorer.id)}
          />
        ),
      },
    ],
    [canEdit, selectedIds],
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
        <div className="checks-list-tools">
          <Input
            variant="secondary"
            fullWidth
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search checks"
            aria-label="Search checks"
          />
          <select value={status} onChange={(event) => setStatus(event.target.value as 'all' | 'on' | 'off')} aria-label="Filter checks by status">
            <option value="all">All statuses</option>
            <option value="on">On</option>
            <option value="off">Off</option>
          </select>
        </div>
        {canEdit && selectedVisibleIds.length > 0 ? (
          <BulkCheckActions ids={selectedVisibleIds} onClear={clearSelection} />
        ) : null}
        {canEdit && visibleScorers.length > 0 ? (
          <div className="checks-selection-tools">
            <Button
              type="button"
              variant="tertiary"
              size="sm"
              onPress={() => {
                if (allVisibleSelected) {
                  setSelectedIds((current) => {
                    const next = new Set(current);
                    visibleScorers.forEach((scorer) => next.delete(scorer.id));
                    return next;
                  });
                } else {
                  setSelectedIds((current) => new Set([...current, ...visibleScorers.map((scorer) => scorer.id)]));
                }
              }}
            >
              {allVisibleSelected ? 'Clear visible' : 'Select visible'}
            </Button>
            {selectedIds.size > selectedVisibleIds.length ? <span className="sub">Filtered selections remain selected.</span> : null}
          </div>
        ) : null}

        {scorers.length === 0 ? <div className="checks-empty">No checks yet.</div> : visibleScorers.length === 0 ? (
          <div className="checks-empty">No checks match this filter.</div>
        ) : (
          <TanStackDataTable
            data={visibleScorers}
            columns={columns}
            rowKey={(scorer) => scorer.id}
            ariaLabel="Configured checks"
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
            <Button type="button" variant="tertiary" size="sm" onPress={() => setSelectedId('')}>
              Close
            </Button>
          </div>
          <EditCheckForm scorer={selected} agents={agents} />
        </Card>
      ) : null}
    </div>
  );
}
