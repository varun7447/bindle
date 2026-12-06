import Link from 'next/link';
import { Button, Card, Input } from '@heroui/react';
import { SearchIcon } from '@/components/Icons';
import { ApiErrorPanel, KindChip, StatusBadge, settle } from '@/components/ui';
import { AddTracesToDataset } from '@/app/evals/Forms';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatRelative, formatTime } from '@/lib/format';
import { interpretEvidenceQuestion } from '@/lib/evidence-query';
import { segments } from '@/lib/search';
import { PageHeader } from '@/components/PageHeader';
import { FilterBar } from '@/components/DesignSystem';

export const dynamic = 'force-dynamic';

export default async function EvidenceAssistantPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession('/assistant');
  const sp = await searchParams;
  const question = typeof sp.q === 'string' ? sp.q.trim().slice(0, 200) : '';
  const interpretation = question ? interpretEvidenceQuestion(question) : undefined;
  const [results, datasets] = interpretation
    ? await Promise.all([
        settle(api.search({ q: interpretation.search || question, window: interpretation.range, agent: interpretation.agent, status: interpretation.failedOnly ? 'failure' : undefined })),
        settle(api.datasets()),
      ])
    : [undefined, undefined];
  const now = Date.now();

  return (
    <div className="operations-page">
      <PageHeader
        icon={<SearchIcon />}
        eyebrow="Operations"
        title="Evidence query"
        description={<>Ask a plain-language question. Bindle shows how it interpreted the question and links every answer to redacted evidence.</>}
        breadcrumb={<Link href="/search">Search</Link>}
      />
      <FilterBar>
        <form className="filters" method="get" action="/assistant" role="search">
          <Input name="q" defaultValue={question} placeholder='e.g. “failed refund runs in the last 24 hours”' aria-label="Evidence question" className="assistant-query-input" maxLength={200} autoFocus variant="secondary" />
          <Button type="submit" variant="primary">Find evidence</Button>
        </form>
        <p className="sub" style={{ marginBottom: 0 }}>Read-only and deterministic: no model call, no stored provider key, and no changes without an explicit action elsewhere in the console.</p>
      </FilterBar>
      {!interpretation ? (
        <Card variant="default">
          <h2>Try a question</h2>
          <div className="chips">
            <Link className="chip" href="/assistant?q=failed+refund+runs+in+the+last+24+hours">Failed refund runs today</Link>
            <Link className="chip" href="/assistant?q=timeout+errors+in+the+last+7+days">Timeout errors this week</Link>
            <Link className="chip" href="/assistant?q=negative+feedback+agent+support">Support agent feedback</Link>
          </div>
        </Card>
      ) : !results!.ok ? <ApiErrorPanel error={results!.error} /> : (
        <>
          <Card variant="default">
            <div className="sub">Interpreted as</div>
            <strong>{interpretation.explanation}</strong>
          </Card>
          {results!.data.hits.length === 0 ? <Card className="empty" variant="default">No evidence matched that interpretation. Try a broader phrase or a longer time window.</Card> : (
            <Card className="bindle-card-flush" variant="default">
              <div className="section-title">
                <h2>{results!.data.hits.length} matching evidence record{results!.data.hits.length === 1 ? '' : 's'}</h2>
                {datasets?.ok ? <AddTracesToDataset traceIds={results!.data.hits.map((h) => h.trace_id)} datasets={datasets.data.datasets.map((d) => ({ id: d.id, name: d.name }))} /> : null}
              </div>
              <ul className="hits">
                {results!.data.hits.map((hit) => (
                  <li key={hit.trace_id}>
                    <div className="hit-head">
                      <KindChip type={hit.step_type} />
                      <StatusBadge status={hit.status} />
                      <Link href={`/traces/${hit.trace_id}?step=${hit.step_id}`}><b>{hit.step_name}</b></Link>
                      <span className="sub">{hit.agent || 'Unnamed agent'}{hit.agent_version ? ` · ${hit.agent_version}` : ''} · <span title={formatTime(hit.start)}>{formatRelative(hit.start, now)}</span></span>
                    </div>
                    {hit.snippet ? <div className="hit-snippet"><span className="sub">{hit.field}: </span>{segments(hit.snippet).map((part, i) => part.match ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>)}</div> : null}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
