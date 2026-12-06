'use client';

import Link from 'next/link';
import { TanStackDataTable } from '@/components/TanStackDataTable';
import type { Dataset, DatasetItem, Experiment } from '@/lib/evals';
import { overall } from '@/lib/evals';
import { formatCount, formatCost, formatDuration, formatPercent, formatRelative } from '@/lib/format';
import type { Session } from '@/lib/sessions';
import { feedbackLabel, outcome } from '@/lib/sessions';
import { RemoveItemButton } from '@/app/evals/Forms';

const TONE = { ok: 'badge-ok', warn: 'badge-warn', failed: 'badge-failed' } as const;

export function SessionsDataTable({ sessions, now }: { sessions: Session[]; now: number }) {
  return (
    <TanStackDataTable
      data={sessions}
      rowKey={(session) => session.session_id}
      ariaLabel="Sessions"
      columns={[
        {
          id: 'session',
          header: 'Session',
          accessor: (session) => session.session_id,
          width: 'minmax(220px, 2fr)',
          cell: (session) => (
            <div className="data-grid-primary">
              <Link href={`/sessions/${encodeURIComponent(session.session_id)}`} className="mono">
                {session.session_id}
              </Link>
              <span className="sub">{session.agent || 'Unnamed agent'}</span>
            </div>
          ),
        },
        {
          id: 'outcome',
          header: 'Outcome',
          accessor: (session) => outcome(session).label,
          cell: (session) => {
            const result = outcome(session);
            const feedback = feedbackLabel(session.feedback);
            return (
              <>
                <span className={`badge ${TONE[result.tone]}`}>{result.label}</span>
                {feedback ? <div className="sub">{feedback}</div> : null}
              </>
            );
          },
        },
        { id: 'turns', header: 'Turns', accessor: (session) => session.runs, align: 'right', cell: (session) => formatCount(session.runs) },
        { id: 'cost', header: 'Cost', accessor: (session) => session.cost_usd, align: 'right', cell: (session) => formatCost(session.cost_usd, session.cost_partial) },
        {
          id: 'duration',
          header: 'Agent time',
          accessor: (session) => session.duration_ms,
          align: 'right',
          cell: (session) => formatDuration(session.duration_ms),
        },
        {
          id: 'last_start',
          header: 'Last turn',
          accessor: (session) => session.last_start,
          cell: (session) => <span title={new Date(session.last_start).toISOString()}>{formatRelative(session.last_start, now)}</span>,
        },
      ]}
    />
  );
}

export function DatasetsDataTable({ datasets, now }: { datasets: Dataset[]; now: number }) {
  return (
    <TanStackDataTable
      data={datasets}
      rowKey={(dataset) => dataset.id}
      ariaLabel="Datasets"
      showCollectionToolbar={false}
      columns={[
        {
          id: 'dataset',
          header: 'Dataset',
          accessor: (dataset) => dataset.name,
          width: 'minmax(240px, 2fr)',
          cell: (dataset) => (
            <div className="data-grid-primary">
              <Link href={`/evals/datasets/${dataset.id}`}><b>{dataset.name}</b></Link>
              {dataset.description ? <span className="sub">{dataset.description}</span> : null}
            </div>
          ),
        },
        { id: 'runs', header: 'Runs', accessor: (dataset) => dataset.items, align: 'right', cell: (dataset) => formatCount(dataset.items) },
        {
          id: 'last_result',
          header: 'Last result',
          accessor: (dataset) => dataset.last_eval ? overall(dataset.last_eval.tallies) : -1,
          align: 'right',
          cell: (dataset) => {
            const rate = dataset.last_eval ? overall(dataset.last_eval.tallies) : null;
            return rate === null ? '–' : `${formatPercent(rate)} passed`;
          },
        },
        {
          id: 'last_checked',
          header: 'Last checked',
          accessor: (dataset) => dataset.last_eval?.created_at ?? '',
          cell: (dataset) => dataset.last_eval ? formatRelative(dataset.last_eval.created_at, now) : <span className="sub">never</span>,
        },
      ]}
    />
  );
}

export function ExperimentsDataTable({ experiments, now }: { experiments: Experiment[]; now: number }) {
  return (
    <TanStackDataTable
      data={experiments}
      rowKey={(experiment) => experiment.id}
      ariaLabel="Experiment history"
      columns={[
        {
          id: 'decision',
          header: 'Decision',
          accessor: (experiment) => experiment.decision,
          width: 'minmax(220px, 1.5fr)',
          cell: (experiment) => (
            <div className="data-grid-primary">
              <Link href={`/evals/experiments/${experiment.id}`}>
                <span className={`badge ${experiment.decision === 'approved' ? 'badge-ok' : experiment.decision === 'blocked' ? 'badge-failed' : 'badge-warn'}`}>
                  {experiment.decision}
                </span>
              </Link>
              <span className="sub">{experiment.reason}</span>
            </div>
          ),
        },
        {
          id: 'versions',
          header: 'Versions',
          accessor: (experiment) => `${experiment.baseline_version} ${experiment.candidate_version}`,
          cell: (experiment) => <span className="mono">{experiment.baseline_version || 'unversioned'} → {experiment.candidate_version || 'unversioned'}</span>,
        },
        { id: 'baseline', header: 'Baseline', accessor: (experiment) => experiment.baseline.pass_rate, align: 'right', cell: (experiment) => formatPercent(experiment.baseline.pass_rate) },
        { id: 'candidate', header: 'Candidate', accessor: (experiment) => experiment.candidate.pass_rate, align: 'right', cell: (experiment) => formatPercent(experiment.candidate.pass_rate) },
        { id: 'created_at', header: 'When', accessor: (experiment) => experiment.created_at, cell: (experiment) => formatRelative(experiment.created_at, now) },
      ]}
    />
  );
}

export function DatasetItemsDataTable({
  datasetId,
  items,
  failureMessages,
}: {
  datasetId: string;
  items: DatasetItem[];
  failureMessages: Record<string, string[]>;
}) {
  return (
    <TanStackDataTable
      data={items}
      rowKey={(item) => item.trace_id}
      ariaLabel="Dataset runs"
      columns={[
        {
          id: 'run',
          header: 'Run',
          accessor: (item) => item.trace_id,
          width: 'minmax(210px, 1.3fr)',
          cell: (item) => (
            <div className="data-grid-primary">
              <Link href={`/traces/${item.trace_id}`} className="mono">{item.trace_id.slice(0, 12)}</Link>
              <span className="sub">
                {item.agent || 'Unnamed agent'}
                {item.version ? ` · ${item.version}` : ''}
                {item.failed ? ' · failed' : ''}
              </span>
              {item.source ? <span className="sub">From {item.source}</span> : null}
            </div>
          ),
        },
        {
          id: 'output',
          header: 'Output',
          accessor: (item) => item.output,
          width: 'minmax(280px, 2fr)',
          cell: (item) => (
            <div style={{ whiteSpace: 'normal' }}>
              <div className="clamp-2" style={{ overflowWrap: 'anywhere' }}>
                {item.output || <span className="sub">No output captured</span>}
              </div>
              {failureMessages[item.trace_id]?.length ? (
                <div className="sub data-grid-critical">✕ {failureMessages[item.trace_id]!.join(' · ')}</div>
              ) : null}
            </div>
          ),
        },
        { id: 'steps', header: 'Steps', accessor: (item) => item.steps, align: 'right', cell: (item) => formatCount(item.steps) },
        { id: 'cost', header: 'Cost', accessor: (item) => item.cost_usd, align: 'right', cell: (item) => formatCost(item.cost_usd, !item.cost_known) },
        { id: 'duration', header: 'Duration', accessor: (item) => item.duration_ms, align: 'right', cell: (item) => formatDuration(item.duration_ms) },
        {
          id: 'actions',
          header: '',
          accessor: (item) => item.trace_id,
          align: 'right',
          width: 'minmax(90px, auto)',
          kind: 'actions',
          sortable: false,
          cell: (item) => <RemoveItemButton datasetId={datasetId} traceId={item.trace_id} />,
        },
      ]}
    />
  );
}
