'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, Input } from '@heroui/react';
import type { Scorer } from '@/lib/evals';
import { describeScorer } from '@/lib/evals';
import { TanStackDataTable } from '@/components/TanStackDataTable';
import { RouteButton } from '@/components/RouteButton';
import { CheckCircleIcon } from '@/components/Icons';
import { CheckButtons, EditCheckDialog, NewCheckDialog } from './Forms';

function ChecksHelp() {
  return (
    <span className="help" tabIndex={0} role="note" aria-label="Definition">
      ?
      <span className="help-text">
        Deterministic checks grade preserved runs without calling a model. Use them to define the pass/fail contract for a release.
      </span>
    </span>
  );
}

export function ChecksWorkspace({ scorers, agents, canEdit }: { scorers: Scorer[]; agents: string[]; canEdit: boolean }) {
  const [selectedId, setSelectedId] = useState('');
  const [creating, setCreating] = useState(false);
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
  const columns = useMemo(
    () => [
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
              setCreating(false);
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
        width: 'minmax(150px, .7fr)',
        cell: (scorer: Scorer) => <CheckButtons id={scorer.id} enabled={scorer.enabled} canEdit={canEdit} />,
      },
    ],
    [canEdit],
  );

  useEffect(() => {
    if (!creating && selectedId && !visibleScorers.some((scorer) => scorer.id === selectedId)) {
      setSelectedId(visibleScorers[0]?.id ?? '');
    }
  }, [creating, selectedId, visibleScorers]);

  return (
    <div className="checks-workspace checks-workspace-list">
      <div className="section-title section-title-rich">
        <div className="section-title-copy">
          <h2 id="checks-h" className="h-icon">
            <CheckCircleIcon />
            Checks
            <ChecksHelp />
          </h2>
          <span className="sub">{scorers.length} configured</span>
        </div>
        <div className="checks-list-head-actions">
          <RouteButton href="/console-api/scorers/export" variant="secondary" size="sm" className="quality-action-button">
            Export
          </RouteButton>
          {canEdit ? (
            <Button
              size="sm"
              variant="primary"
              className="quality-action-button"
              onPress={() => {
                setCreating(true);
                setSelectedId('');
              }}
            >
              Create check
            </Button>
          ) : null}
        </div>
      </div>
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

      {creating ? <NewCheckDialog agents={agents} onClose={() => setCreating(false)} /> : null}
      {!creating && selected && canEdit ? <EditCheckDialog scorer={selected} agents={agents} onClose={() => setSelectedId('')} /> : null}
    </div>
  );
}
