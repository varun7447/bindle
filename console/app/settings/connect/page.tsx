import Link from 'next/link';
import { Card } from '@heroui/react';
import { SettingsSectionHeader } from '@/components/SettingsSectionHeader';
import { ENDPOINT_PLACEHOLDER, FRAMEWORKS, envBlock, frameworkById, ingestUrl } from '@/lib/snippets';
import { one } from '@/lib/ids';
import { requireSession } from '@/lib/auth';
import { WaitForTrace } from './WaitForTrace';

export default async function ConnectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSession('/settings/connect');
  const fw = frameworkById(one((await searchParams).fw));
  const endpoint = ingestUrl(process.env.BINDLE_PUBLIC_INGEST_URL);

  return (
    <>
      <div className="section-intro">
        <SettingsSectionHeader
          eyebrow="Integration"
          title="Connect an agent"
          description="Three steps, no agent to host. Your app sends OpenTelemetry straight to Bindle."
        />
      </div>

      <div className="grid-2">
        <Card className="panel settings-surface-card" variant="default">
          <nav className="chips" aria-label="Framework">
            {FRAMEWORKS.map((f) => (
              <Link key={f.id} href={`/settings/connect?fw=${f.id}`} scroll={false} aria-current={f.id === fw.id ? 'true' : undefined}>
                {f.label}
              </Link>
            ))}
          </nav>
          <ol className="steps-list">
            <li>
              <h2>Install</h2>
              <pre className="code">{fw.install}</pre>
            </li>
            <li>
              <h2>Set your key and endpoint</h2>
              <pre className="code">{envBlock(endpoint)}</pre>
              <div className="sub">
                <Link href="/settings/keys">Create an ingest key</Link> and set it as <code>BINDLE_API_KEY</code>. Keep keys out of
                source code. Locally, <code>deploy/local/.env</code> already has one.
              </div>
              {endpoint === ENDPOINT_PLACEHOLDER ? (
                <div className="sub">
                  This console doesn&apos;t know its ingest URL (<code>BINDLE_PUBLIC_INGEST_URL</code> isn&apos;t set). Use the
                  ingest address of your Bindle deployment. Without <code>BINDLE_ENDPOINT</code> the SDK sends nothing.
                </div>
              ) : null}
            </li>
            <li>
              <h2>{fw.id === 'otel' ? 'Point your exporter at Bindle' : 'Initialize'}</h2>
              <pre className="code">{fw.code.replace('{{ENDPOINT}}', endpoint)}</pre>
              {fw.note ? <div className="sub">{fw.note}</div> : null}
            </li>
          </ol>
        </Card>

        <div className="stack">
          <Card className="panel settings-surface-card" variant="default" aria-label="First trace">
            <WaitForTrace />
          </Card>
          <Card className="panel settings-surface-card" variant="default">
            <h2>What gets captured</h2>
            <ul className="sub" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
              <li>Every LLM call, tool call, retrieval, decision, retry and handoff as a step in one trace.</li>
              <li>
                PII and secrets are redacted in your process before export, and again on our servers. Set{' '}
                <code>BINDLE_CAPTURE_CONTENT=false</code> to send no prompts or outputs at all.
              </li>
              <li>Export is asynchronous and bounded: if Bindle is slow or down, spans are dropped, never your agent.</li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
