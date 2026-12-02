import Link from 'next/link';
import { Card } from '@heroui/react';
import { buttonVariants } from '@heroui/styles';
import { ReviewIcon } from '@/components/Icons';
import { ApiErrorPanel, settle } from '@/components/ui';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { ReviewWorkspace } from './ReviewWorkspace';
import { PageHeader } from '@/components/PageHeader';

export const dynamic = 'force-dynamic';

export default async function ReviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession('/review');
  const sp = await searchParams;
  const source = typeof sp.source === 'string' ? sp.source : 'all';
  const requestedStatus = typeof sp.status === 'string' ? sp.status : 'open';
  const status = ['open', 'accepted', 'rejected', 'uncertain'].includes(requestedStatus) ? requestedStatus : 'open';
  const [queue, datasets] = await Promise.all([settle(api.reviewQueue(status, source)), settle(api.datasets())]);
  const stats = queue.ok ? queue.data.stats : null;
  const shownLabel = status === 'open' ? 'need review' : status;
  const statusHref = (nextStatus: string) => `/review?${new URLSearchParams({ status: nextStatus, source }).toString()}`;
  const sourceHref = (nextSource: string) => `/review?${new URLSearchParams({ status, source: nextSource }).toString()}`;
  return (
    <div className="heroui-review-route">
      <PageHeader
        icon={<ReviewIcon />}
        eyebrow="Human review"
        title="Review queue"
        description="Turn uncertain agent behavior into trusted evaluation evidence."
      />
      {queue.ok && stats ? (
        <Card className="review-overview heroui-review-card" variant="secondary" aria-label="Review queue summary">
          <div className="review-overview-main">
            <div className="eyebrow">7-day review window</div>
            <h2>{status === 'open' ? `${stats.open} cases need your review` : `${stats[status as 'accepted' | 'rejected' | 'uncertain']} ${shownLabel} cases`}</h2>
            <p>Review the evidence, record the decision, then keep accepted cases available for evaluation.</p>
          </div>
          <div className="review-overview-stats">
            <div><b>{stats.total}</b><span>Total cases</span></div>
            <div><b>{stats.reviewed}</b><span>Reviewed</span></div>
            <div><b>{stats.reviewer_count}</b><span>Reviewers</span></div>
            <div><b>{stats.agreement_rate ? `${Math.round(stats.agreement_rate * 100)}%` : '—'}</b><span>Agreement</span></div>
          </div>
        </Card>
      ) : null}
      <Card className="review-toolbar heroui-review-card" variant="default" aria-label="Review queue filters">
        <div className="review-toolbar-row">
          <div>
            <h2>Cases</h2>
            <span className="sub">{queue.ok ? `${queue.data.cases.length} shown · ${shownLabel}` : 'Unable to load the queue'}</span>
          </div>
          <nav className="review-status-tabs" aria-label="Review status">
            {[
              ['open', 'Needs review', stats?.open],
              ['accepted', 'Accepted', stats?.accepted],
              ['rejected', 'Rejected', stats?.rejected],
              ['uncertain', 'Uncertain', stats?.uncertain],
            ].map(([value, label, count]) => (
              <Link
                key={value}
                href={statusHref(String(value))}
                className={`${buttonVariants({ variant: status === value ? 'secondary' : 'ghost', size: 'sm' })} review-filter-control`}
                aria-current={status === value ? 'page' : undefined}
              >
                <span>{label}</span>
                {typeof count === 'number' ? <b>{count}</b> : null}
              </Link>
            ))}
          </nav>
        </div>
        <nav className="review-source-tabs" aria-label="Review source">
          {[
            ['all', 'All sources'],
            ['failed_runs', 'Failed runs'],
            ['negative_feedback', 'Negative feedback'],
            ['failed_score', 'Failed scores'],
          ].map(([value, label]) => (
            <Link
              key={value}
              href={sourceHref(String(value))}
              className={`${buttonVariants({ variant: source === value ? 'secondary' : 'ghost', size: 'sm' })} review-filter-control`}
              aria-current={source === value ? 'page' : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </Card>
      {!queue.ok ? <ApiErrorPanel error={queue.error} /> : queue.data.cases.length === 0 ? (
        <Card className="review-empty heroui-review-card" variant="default">
          <div className="review-empty-icon" aria-hidden="true">✓</div>
          <h2>{status === 'open' ? 'The queue is clear' : `No ${shownLabel} cases`}</h2>
          <p>{status === 'open' ? 'New failed runs, negative feedback, and failed scores will appear here.' : 'Try another status or source filter.'}</p>
        </Card>
      ) : (
        <Card className="panel panel-flush review-table-panel heroui-review-card" variant="default" aria-label={`${shownLabel} review cases`}>
          <ReviewWorkspace cases={queue.data.cases} datasets={datasets.ok ? datasets.data.datasets : []} />
        </Card>
      )}
    </div>
  );
}
