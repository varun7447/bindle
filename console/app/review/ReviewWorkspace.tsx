'use client';

import Link from 'next/link';
import { Button } from '@heroui/react';
import { useState } from 'react';
import { TanStackDataTable } from '@/components/TanStackDataTable';
import { QualityDialog } from '@/app/evals/Forms';
import type { ReviewQueueItem } from '@/lib/evals';
import { formatCost, formatDuration, formatRelative } from '@/lib/format';
import { PromoteForm, ReviewForm } from './Forms';
import { RouteButton } from '@/components/RouteButton';

type DatasetOption = { id: string; name: string };

function caseTitle(item: ReviewQueueItem): string {
  return item.case.label || (item.run.failed ? 'Failed agent run' : 'Agent run requiring review');
}

function statusLabel(status: ReviewQueueItem['case']['status']): string {
  return status === 'open' ? 'Needs review' : status;
}

function ReviewDetails({ item, datasets, onClose }: { item: ReviewQueueItem; datasets: DatasetOption[]; onClose: () => void }) {
  const { case: reviewCase, run } = item;
  return (
    <QualityDialog
      eyebrow="Review case"
      title={caseTitle(item)}
      description="Review the preserved evidence, record a decision, and promote accepted cases into evaluation data."
      onClose={onClose}
    >
      <div className="review-dialog-content">
        <div className="review-dialog-meta">
          <span className={`review-status review-status-${reviewCase.status}`}>{statusLabel(reviewCase.status)}</span>
          <span className="badge badge-warn">{reviewCase.source}</span>
          <span className="sub">{run.agent || 'Unnamed agent'}{run.version ? ` · ${run.version}` : ''}</span>
          <span className="sub">{formatRelative(reviewCase.created_at, Date.now())}</span>
        </div>

        <div className="review-dialog-signals" aria-label="Run signals">
          <span className={run.failed ? 'review-signal review-signal-critical' : 'review-signal'}>{run.failed ? '✕ Failed' : '✓ Completed'}</span>
          <span className="review-signal">{formatDuration(run.duration_ms)}</span>
          <span className="review-signal">{run.steps} steps</span>
          <span className="review-signal">{formatCost(run.cost_usd, !run.cost_known)}</span>
        </div>

        <div className="review-dialog-output">
          <div className="review-output-header">
            <span>Agent output</span>
            <Link href={`/traces/${run.trace_id}`}>Open full trace →</Link>
          </div>
          <p>{run.output || <span className="sub">No output was captured for this run.</span>}</p>
        </div>

        {reviewCase.status === 'open' ? (
          <ReviewForm id={reviewCase.id} />
        ) : (
          <div className="review-recorded">
            <div className="review-section-label">Decision recorded</div>
            <div className={`review-recorded-status review-recorded-${reviewCase.status}`}>
              <span aria-hidden="true">{reviewCase.status === 'accepted' ? '✓' : reviewCase.status === 'rejected' ? '×' : '?'}</span>
              {reviewCase.status === 'accepted' ? 'Accepted as a real problem' : reviewCase.status === 'rejected' ? 'Rejected as a false positive' : 'Marked uncertain'}
            </div>
            {reviewCase.label ? <p><b>Label:</b> {reviewCase.label}</p> : null}
            {reviewCase.comment ? <p><b>Comment:</b> {reviewCase.comment}</p> : null}
            <RouteButton href={`/review/history/${reviewCase.id}`} variant="secondary" size="sm">View decision history</RouteButton>
          </div>
        )}

        {reviewCase.status === 'accepted' ? (
          <div className="review-dialog-promote">
            <div>
              <b>Preserve this evidence</b>
              <span className="sub">Add the accepted run to a dataset for future evaluations.</span>
            </div>
            {datasets.length > 0 ? <PromoteForm id={reviewCase.id} datasets={datasets} /> : <RouteButton variant="secondary" size="sm" href="/evals/datasets">Create a dataset first</RouteButton>}
          </div>
        ) : null}
      </div>
    </QualityDialog>
  );
}

export function ReviewWorkspace({ cases, datasets }: { cases: ReviewQueueItem[]; datasets: DatasetOption[] }) {
  const [selectedId, setSelectedId] = useState('');
  const selected = cases.find((item) => item.case.id === selectedId);

  return (
    <>
      <TanStackDataTable
        data={cases}
        rowKey={(item) => item.case.id}
        ariaLabel="Review cases"
        showCollectionToolbar={false}
        pageSize={10}
        columns={[
          {
            id: 'case',
            header: 'Case',
            accessor: (item) => caseTitle(item),
            width: 'minmax(260px, 1.7fr)',
            cell: (item) => (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="review-table-case"
                onPress={() => setSelectedId(item.case.id)}
                aria-haspopup="dialog"
                aria-label={`Open ${caseTitle(item)} for review`}
              >
                <strong>{caseTitle(item)}</strong>
                <span>{item.run.agent || 'Unnamed agent'}{item.run.version ? ` · ${item.run.version}` : ''}</span>
                <span className="review-table-case-meta">
                  {item.run.steps} steps · {formatDuration(item.run.duration_ms)} · {formatCost(item.run.cost_usd, !item.run.cost_known)}
                </span>
              </Button>
            ),
          },
          {
            id: 'status',
            header: 'Status',
            accessor: (item) => statusLabel(item.case.status),
            cell: (item) => <span className={`review-status review-status-${item.case.status}`}>{statusLabel(item.case.status)}</span>,
          },
          {
            id: 'source',
            header: 'Source',
            accessor: (item) => item.case.source,
            cell: (item) => <span>{item.case.source}</span>,
          },
          {
            id: 'signal',
            header: 'Signal',
            accessor: (item) => item.run.failed ? 'Failed' : 'Completed',
            cell: (item) => <span className={item.run.failed ? 'data-grid-critical' : 'data-grid-positive'}>{item.run.failed ? 'Failed' : 'Completed'}</span>,
          },
          {
            id: 'created',
            header: 'Created',
            accessor: (item) => item.case.created_at,
            cell: (item) => <span title={new Date(item.case.created_at).toISOString()}>{formatRelative(item.case.created_at, Date.now())}</span>,
          },
          {
            id: 'details',
            header: '',
            accessor: () => '',
            align: 'right',
            width: 'minmax(120px, auto)',
            kind: 'actions',
            sortable: false,
            cell: (item) => (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onPress={() => setSelectedId(item.case.id)}
                aria-haspopup="dialog"
              >
                View details
              </Button>
            ),
          },
        ]}
      />
      {selected ? <ReviewDetails item={selected} datasets={datasets} onClose={() => setSelectedId('')} /> : null}
    </>
  );
}
