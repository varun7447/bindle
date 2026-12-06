import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button, Table, TextArea } from '@heroui/react';
import { BotIcon } from '@/components/Icons';
import { ApiErrorPanel, Help, settle } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatRelative } from '@/lib/format';
import { one } from '@/lib/ids';
import { STATUS_LABEL, checkOf, isFlagged, learningOn, nextStep, scanReason, targetHref } from '@/lib/learning';
import type { Scan, VaultNote } from '@/lib/learning';
import { measurementLine, proofLine, releaseState } from '@/lib/shipping';
import { killSkillAction, reviewAction, saveNoteAction, skillAction } from '../actions';
import { AgentTable } from '../../AgentTable';

export const dynamic = 'force-dynamic';

const DONE: Record<string, string> = {
  approve: 'Approved.',
  retire: 'Retired.',
  restore: 'Restored as a draft.',
  review: 'Scan cleared for this text.',
  saved: 'Saved as a new version.',
  kill: 'Switched off. Agents drop the skill within a minute.',
  unkill: 'Switched back on.',
};

export default async function NotePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession('/agents/learning/note');
  const sp = await searchParams;
  const features = await settle(api.features());
  if (!features.ok || !learningOn(features.data.features)) notFound();
  const agent = one(sp.agent) ?? '';
  const path = one(sp.path) ?? '';
  const res = await settle(api.vaultNote(agent, path));
  const isNew = !res.ok && res.error instanceof ApiError && res.error.status === 404;
  if (!res.ok && !isNew) return <ApiErrorPanel error={res.error} />;
  const note: VaultNote | null = res.ok ? res.data : null;
  const isSkill = note?.kind === 'skill';
  const [vault, reviewers, proofs, shipped] = await Promise.all([
    settle(api.vault(agent)),
    settle(api.securityReviewers()),
    isSkill ? settle(api.skillProofs(agent, path)) : Promise.resolve(undefined),
    isSkill ? settle(api.skillReleases(agent, path)) : Promise.resolve(undefined),
  ]);
  const owner = vault.ok ? vault.data.owner : '';
  const hasPassport = vault.ok ? vault.data.passport : false;
  const scan = note ? (note.scan as Scan) : undefined;
  const check = note ? checkOf(note) : undefined;
  const now = Date.now();
  const error = one(sp.error);
  const done = one(sp.done);
  const hidden = (sha: string) => (
    <>
      <input type="hidden" name="agent" value={agent} />
      <input type="hidden" name="path" value={path} />
      <input type="hidden" name="sha256" value={sha} />
    </>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="title">
            <span className="title-icon" aria-hidden="true">
              <BotIcon />
            </span>
            <span className="mono">{path}</span>
          </h1>
          <div className="sub">
            <Link href={`/agents/learning?${new URLSearchParams({ agent }).toString()}`}>{agent}</Link> · knowledge vault
            {note ? ` · version ${note.version} · ${note.kind}` : ' · new note'}
          </div>
        </div>
      </div>

      {error ? (
        <div className="banner banner-critical" role="alert">
          <span className="banner-icon" aria-hidden="true">
            ✕
          </span>
          <div className="banner-title">{error}</div>
        </div>
      ) : done && DONE[done] ? (
        <div className="banner banner-good" role="status">
          <span className="banner-icon" aria-hidden="true">
            ✓
          </span>
          <div className="banner-title">{DONE[done]}</div>
        </div>
      ) : null}

      {note && note.kind === 'skill' ? (
        <section className="bindle-surface" style={{ marginBottom: 16 }} aria-labelledby="status-h">
          <h2 id="status-h" style={{ marginTop: 0 }}>
            {note.status ? STATUS_LABEL[note.status] : ''} · {nextStep(note, owner, hasPassport)}
          </h2>
          <ul className="story-lines">
            <li className={scan?.flagged ? 't-warning' : 't-good'}>
              <span className="dot" aria-hidden="true">
                {scan?.flagged ? '!' : '✓'}
              </span>
              {scan?.flagged
                ? `Security scan: the text ${(scan.reasons ?? []).map(scanReason).join('; ')}.${note.reviewed_sha256 === note.sha256 ? ` Cleared by ${note.reviewed_by}.` : ''}`
                : 'Security scan: no injected instructions, hidden text or secrets.'}
            </li>
            <li className={check?.ok ? 't-good' : 't-warning'}>
              <span className="dot" aria-hidden="true">
                {check?.ok ? '✓' : '!'}
              </span>
              {check?.ok
                ? `Passport check: every tool (${(check.tools ?? []).join(', ') || 'none'}) and data class it names is in the passport.`
                : `Passport check: ${check?.reason ?? 'not run'}.`}
            </li>
          </ul>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            {note.status === 'proven' ? (
              <form action={skillAction}>
                {hidden(note.sha256)}
                <input type="hidden" name="action" value="approve" />
                <Button type="submit" variant="primary" size="sm">
                  Approve
                </Button>
              </form>
            ) : null}
            {isFlagged(note) && note.reviewed_sha256 !== note.sha256 && reviewers.ok && reviewers.data.me ? (
              <form action={reviewAction}>
                {hidden(note.sha256)}
                <Button type="submit" variant="secondary" size="sm">
                  Clear the scan (security reviewer)
                </Button>
              </form>
            ) : null}
            {note.status !== 'retired' ? (
              <form action={skillAction}>
                {hidden(note.sha256)}
                <input type="hidden" name="action" value="retire" />
                <Button type="submit" variant="secondary" size="sm">
                  Retire
                </Button>
              </form>
            ) : (
              <form action={skillAction}>
                {hidden(note.sha256)}
                <input type="hidden" name="action" value="restore" />
                <Button type="submit" variant="secondary" size="sm">
                  Restore as draft
                </Button>
              </form>
            )}
          </div>
        </section>
      ) : null}

      {proofs?.ok && note ? (
        <section className="bindle-surface" style={{ marginBottom: 16 }} aria-labelledby="proof-h">
          <h2 id="proof-h" style={{ marginTop: 0 }}>
            Proof{' '}
            <Help>
              Replay of the lesson&apos;s recorded failures with this skill, run in your environment with bindle skills prove. A skill is proven when it
              fixes enough of them (the workspace threshold) with no eval regressions. Approval needs a passing proof for this exact text.
            </Help>
          </h2>
          {proofs.data.proofs.length === 0 ? (
            <div className="empty">
              Not proven yet. Run: <code>bindle skills prove {path.replace(/\/SKILL\.md$/, '')} --agent-name {agent} --agent module:function</code>
            </div>
          ) : (
            <ul className="story-lines">
              {proofs.data.proofs.slice(0, 5).map((p) => (
                <li key={p.id} className={p.passed ? 't-good' : 't-warning'}>
                  <span className="dot" aria-hidden="true">
                    {p.passed ? '✓' : '!'}
                  </span>
                  {proofLine(p)} {p.sha256 === note.sha256 ? '' : '(an earlier text)'} <span className="sub">{formatRelative(p.uploaded_at, now)}</span>
                  {p.report.gaps.length > 0 && p.sha256 === note.sha256 ? (
                    <ul className="sub" style={{ margin: '4px 0 0 18px' }}>
                      {p.report.gaps.slice(0, 5).map((g) => (
                        <li key={g}>{g}</li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {shipped?.ok && shipped.data.releases.length > 0 ? (
        <section className="bindle-surface bindle-surface-flush" style={{ marginBottom: 16 }} aria-labelledby="releases-h">
          <div className="section-title">
            <h2 id="releases-h">
              Releases{' '}
              <Help>Each approval ships the approved text as the next release. Agents get the newest active one; a rolled-back release isn&apos;t served.</Help>
            </h2>
            {shipped.data.releases.some((r) => r.serving) ? (
              <form action={killSkillAction}>
                <input type="hidden" name="agent" value={agent} />
                <input type="hidden" name="path" value={path} />
                <input type="hidden" name="from" value="note" />
                <input type="hidden" name="killed" value={String(!shipped.data.settings.killed.includes(path))} />
                <Button type="submit" variant="secondary" size="sm">
                  {shipped.data.settings.killed.includes(path) ? 'Switch back on' : 'Kill switch: stop this skill'}
                </Button>
              </form>
            ) : null}
          </div>
          <AgentTable ariaLabel="Skill releases">
            <Table.Header>
                <Table.Column isRowHeader>Release</Table.Column>
                <Table.Column>State</Table.Column>
                <Table.Column>Measured</Table.Column>
                <Table.Column>Released</Table.Column>
            </Table.Header>
            <Table.Body>
              {shipped.data.releases.map((r) => (
                <Table.Row key={r.release}>
                  <Table.Cell>{r.release}</Table.Cell>
                  <Table.Cell>{releaseState(r, shipped.data.settings.killed)}</Table.Cell>
                  <Table.Cell>{r.state === 'active' ? measurementLine(r.measurement) : ''}</Table.Cell>
                  <Table.Cell>{formatRelative(r.released_at, now)}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </AgentTable>
        </section>
      ) : null}

      <section className="bindle-surface" style={{ marginBottom: 16 }} aria-labelledby="edit-h">
        <h2 id="edit-h" style={{ marginTop: 0 }}>
          {note ? 'Text' : 'Write the note'}{' '}
          <Help>
            Saving creates a new version. Secrets and personal data are redacted before storage. Editing a skill makes it a draft again: its proof, review
            and approval apply to the text they were given for.
          </Help>
        </h2>
        <form action={saveNoteAction}>
          <input type="hidden" name="agent" value={agent} />
          <input type="hidden" name="path" value={path} />
          <input type="hidden" name="base" value={note?.sha256 ?? ''} />
          <label className="visually-hidden" htmlFor="note-content">
            Note text
          </label>
          <TextArea id="note-content" name="content" rows={18} defaultValue={note?.content ?? ''} className="mono" required />
          <Button type="submit" variant="secondary" size="sm" style={{ marginTop: 8 }}>
            Save
          </Button>
        </form>
      </section>

      {note ? (
        <div className="grid-2">
          <section className="bindle-surface" aria-labelledby="links-h">
            <h2 id="links-h" style={{ marginTop: 0 }}>
              Links
            </h2>
            {(note.links ?? []).length === 0 && (note.backlinks ?? []).length === 0 ? <div className="empty">No [[links]] to or from this note.</div> : null}
            {(note.links ?? []).length > 0 ? (
              <>
                <div className="sub">Links to</div>
                <ul>
                  {note.links!.map((l) => (
                    <li key={l}>
                      <Link href={targetHref(l, agent)} className="mono">
                        {l}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {(note.backlinks ?? []).length > 0 ? (
              <>
                <div className="sub">Linked from</div>
                <ul>
                  {note.backlinks!.map((l) => (
                    <li key={l}>
                      <Link href={targetHref(l, agent)} className="mono">
                        {l}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
          <section className="bindle-surface bindle-surface-flush" aria-labelledby="history-h">
            <div className="section-title">
              <h2 id="history-h">History</h2>
              <span className="sub">Newest first · every version is kept</span>
            </div>
            <AgentTable ariaLabel="Note history">
              <Table.Header>
                  <Table.Column isRowHeader>
                    #
                  </Table.Column>
                  <Table.Column>What</Table.Column>
                  <Table.Column>Who</Table.Column>
                  <Table.Column>When</Table.Column>
              </Table.Header>
              <Table.Body>
                {(note.versions ?? []).map((v) => (
                  <Table.Row key={v.version}>
                    <Table.Cell>
                      {v.version}
                    </Table.Cell>
                    <Table.Cell>
                      {v.action}
                      {v.status ? ` → ${v.status}` : ''}
                    </Table.Cell>
                    <Table.Cell className="mono">{v.edited_by}</Table.Cell>
                    <Table.Cell>{formatRelative(v.edited_at, now)}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </AgentTable>
          </section>
        </div>
      ) : null}
    </>
  );
}
