import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ReviewIcon } from '@/components/Icons';
import { ApiErrorPanel, settle } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatRelative } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function ReviewHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  await requireSession(`/review/history/${id}`);
  if (!/^rc_[0-9a-f]{20}$/.test(id)) notFound();
  const history = await settle(api.reviewHistory(id));
  if (!history.ok && history.error instanceof ApiError && history.error.status === 404) notFound();
  return (
    <>
      <div className="page-head">
        <div>
          <div className="sub"><Link href="/review">Review queue</Link> / History</div>
          <h1 className="title"><span className="title-icon" aria-hidden="true"><ReviewIcon /></span>Review history</h1>
          <div className="sub mono">{id}</div>
        </div>
      </div>
      {!history.ok ? <ApiErrorPanel error={history.error} /> : history.data.decisions.length === 0 ? (
        <section className="panel empty">No decisions have been recorded for this case.</section>
      ) : (
        <section className="panel panel-flush">
          <div className="section-title"><h2>Append-only decisions</h2><span className="sub">Original evidence is unchanged</span></div>
          <table>
            <thead><tr><th style={{ paddingLeft: 18 }}>Decision</th><th>Label</th><th>Reviewer</th><th>Comment</th><th style={{ paddingRight: 18 }}>When</th></tr></thead>
            <tbody>
              {history.data.decisions.map((item) => {
                const decision = item as { id: string; decision: string; label: string; reviewer_id?: string; comment: string; created_at: string };
                return <tr key={decision.id}>
                  <td style={{ paddingLeft: 18 }}><span className={`badge ${decision.decision === 'accepted' ? 'badge-ok' : decision.decision === 'rejected' ? 'badge-failed' : 'badge-warn'}`}>{decision.decision}</span></td>
                  <td>{decision.label || '—'}</td>
                  <td className="mono">{decision.reviewer_id || 'local owner'}</td>
                  <td>{decision.comment || '—'}</td>
                  <td style={{ paddingRight: 18 }}>{formatRelative(decision.created_at, Date.now())}</td>
                </tr>;
              })}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
