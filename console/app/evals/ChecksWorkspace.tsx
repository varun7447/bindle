'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Input } from '@heroui/react';
import { buttonVariants } from '@heroui/styles';
import type { Scorer } from '@/lib/evals';
import { describeScorer } from '@/lib/evals';
import { CheckButtons, EditCheckDialog, NewCheckDialog } from './Forms';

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

  useEffect(() => {
    if (!creating && selectedId && !visibleScorers.some((scorer) => scorer.id === selectedId)) {
      setSelectedId(visibleScorers[0]?.id ?? '');
    }
  }, [creating, selectedId, visibleScorers]);

  return (
    <div className="checks-workspace checks-workspace-list">
      <section className="checks-list-pane" aria-labelledby="checks-table-title">
        <div className="checks-list-head">
          <div>
            <strong id="checks-table-title">Checks</strong>
            <span className="sub">{scorers.length} configured</span>
          </div>
          <div className="checks-list-head-actions">
            <a
              href="/console-api/scorers/export"
              className={`${buttonVariants({ variant: 'outline', size: 'sm' })} quality-action-button`}
            >
              Export
            </a>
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
                New check
              </Button>
            ) : null}
          </div>
        </div>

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
          <div className="check-card-grid" aria-label="Configured checks">
            {visibleScorers.map((scorer) => (
              <Card key={scorer.id} className="check-card" variant="secondary">
                <div className="check-card-body">
                  <div className="check-card-head">
                    <button
                      type="button"
                      className="check-card-name"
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
                    <span className={`check-status-pill ${scorer.enabled ? 'is-on' : 'is-off'}`}>
                      {scorer.enabled ? 'On' : 'Off'}
                    </span>
                  </div>
                  <p className="check-card-rule">{describeScorer(scorer)}</p>
                  <div className="check-card-meta">
                    <span>Applies to</span>
                    <strong>{scorer.agent || 'All agents'}</strong>
                  </div>
                  {canEdit ? <CheckButtons id={scorer.id} enabled={scorer.enabled} canEdit={canEdit} /> : null}
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {creating ? <NewCheckDialog agents={agents} onClose={() => setCreating(false)} /> : null}
      {!creating && selected && canEdit ? <EditCheckDialog scorer={selected} agents={agents} onClose={() => setSelectedId('')} /> : null}
    </div>
  );
}
