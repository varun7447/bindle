import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button, Input, Table } from '@heroui/react';
import { BotIcon, LayersIcon, ShieldIcon, SparklesIcon } from '@/components/Icons';
import { ApiErrorPanel, Help, settle } from '@/components/ui';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatCount, formatRelative } from '@/lib/format';
import { one } from '@/lib/ids';
import { LEDGER_DAYS, asLedgerDays } from '@/lib/ledger';
import { STATUS_LABEL, causeLabel, isFlagged, learningOn, learningSentence, noteHref, vaultGraph } from '@/lib/learning';
import { measurementLine, releaseState, shippingSentence } from '@/lib/shipping';
import { killSkillAction, shipSettingsAction } from './actions';
import { AgentTabs } from '../AgentTabs';
import { AgentScope } from '../AgentScope';
import { VaultGraph } from './VaultGraph';
import { PageHeader } from '@/components/PageHeader';
import { RouteButton } from '@/components/RouteButton';
import { AgentTable } from '../AgentTable';

export const dynamic = 'force-dynamic';

export default async function LearningPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession('/agents/learning');
  const sp = await searchParams;
  const features = await settle(api.features());
  if (!features.ok || !learningOn(features.data.features)) notFound();

  const days = asLedgerDays(one(sp.days));
  const insightsWindow = days === 1 ? '24h' : days === 7 ? '7d' : '30d';
  const [ins, all] = await Promise.all([settle(api.insights(insightsWindow)), settle(api.lessons())]);
  const agents = [...new Set([...(ins.ok ? ins.data.agents.map((a) => a.agent) : []), ...(all.ok ? all.data.lessons.map((l) => l.agent) : [])])].filter(
    (a) => a !== '',
  );
  const requested = one(sp.agent);
  const agent = requested || agents[0];
  const choices = agent && !agents.includes(agent) ? [agent, ...agents] : agents;
  const [vault, shipping] = agent ? await Promise.all([settle(api.vault(agent)), settle(api.skillReleases(agent))]) : [undefined, undefined];
  const lessons = all.ok && agent ? all.data.lessons.filter((l) => l.agent === agent) : [];
  const notes = vault?.ok ? vault.data.notes : [];
  const graph = vault?.ok ? vaultGraph(vault.data.notes, vault.data.links) : null;
  const now = Date.now();
  const error = one(sp.error);
  const done = one(sp.done);
  const q = (values: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) {
      if (value !== undefined && !(key === 'days' && value === '30')) params.set(key, value);
    }
    const query = params.toString();
    return query ? `/agents/learning?${query}` : '/agents/learning';
  };
  const DONE: Record<string, string> = {
    shipping: 'Saved. Agents pick up the change within a minute.',
    kill: 'Switched off. Agents drop the skill within a minute.',
    unkill: 'Switched back on.',
  };

  return (
    <div className="operations-page">
      <PageHeader
        icon={<BotIcon />}
        eyebrow="Governance"
        title="Agents"
        description="Learning · lessons from repeated failures, skills drafted from them, and each agent&apos;s knowledge vault"
        meta={
          <div className="seg" role="group" aria-label="Period">
            {LEDGER_DAYS.map((period) => (
              <Link key={period} href={q({ agent, days: String(period) })} aria-current={period === days ? 'true' : undefined}>
                {period === 1 ? 'Today' : `${period}d`}
              </Link>
            ))}
          </div>
        }
      />

      <AgentTabs agent={agent} current="learning" ledger={features.data.features.includes('ledger')} learning />

      <AgentScope
        agents={choices}
        agent={agent}
        hrefForAgent={(name) => q({ agent: name, days: String(days) })}
        description="Lessons, skills, shipping, and vault data below are scoped to this agent."
      />

      {!agent ? (
        <section className="bindle-surface">
          <div className="empty">No named agents have sent runs in the last 30 days.</div>
        </section>
      ) : (
        <>
          {all.ok ? null : <ApiErrorPanel error={all.error} />}
          {vault && !vault.ok ? <ApiErrorPanel error={vault.error} /> : null}
          <div className="banner banner-empty" role="status">
            <span className="banner-icon" aria-hidden="true">
              ·
            </span>
            <div>
              <div className="banner-title">{learningSentence(agent, lessons, notes)}</div>
              <div className="banner-detail">
                {vault?.ok && !vault.data.passport
                  ? 'This agent has no passport: skills can be drafted, but not approved.'
                  : vault?.ok
                    ? `Skills are approved by the agent's owner, ${vault.data.owner}.`
                    : ''}
              </div>
            </div>
          </div>

          <section className="bindle-surface bindle-surface-flush" aria-labelledby="lessons-h" style={{ marginBottom: 16 }}>
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <h2 id="lessons-h" className="h-icon">
                  <LayersIcon />
                  Lessons{' '}
                  <Help>
                    A lesson is the same failure (same step, tool and error shape) in at least {all.ok ? all.data.min_runs : 5} runs over the last 7 days,
                    recomputed hourly. Draft a skill from one with your own model: bindle skills draft --lesson &lt;id&gt; --writer module:function.
                  </Help>
                </h2>
                <span className="sub">Repeated failures, ranked by affected runs.</span>
              </div>
            </div>
            {lessons.length === 0 ? (
              <div className="empty">No repeated failures for this agent in the last 7 days.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <AgentTable ariaLabel="Agent lessons">
                  <Table.Header>
                      <Table.Column isRowHeader>Lesson</Table.Column>
                      <Table.Column>Likely cause</Table.Column>
                      <Table.Column>Runs</Table.Column>
                      <Table.Column>Last seen</Table.Column>
                      <Table.Column>Evidence</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {lessons.map((l) => (
                      <Table.Row key={l.id}>
                        <Table.Cell>
                          {l.title}
                          <div className="sub mono">{l.id}</div>
                        </Table.Cell>
                        <Table.Cell>{causeLabel(l.cause)}</Table.Cell>
                        <Table.Cell>{formatCount(l.runs)}</Table.Cell>
                        <Table.Cell>{formatRelative(l.last_seen, now)}</Table.Cell>
                        <Table.Cell>
                          {l.evidence.slice(0, 3).map((t, i) => (
                            <span key={t}>
                              {i ? ', ' : ''}
                              <Link href={`/traces/${t}`} className="mono">
                                {t.slice(0, 8)}
                              </Link>
                            </span>
                          ))}
                          {l.evidence.length > 3 ? <span className="sub"> +{l.evidence.length - 3}</span> : null}
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </AgentTable>
              </div>
            )}
          </section>

          {error ? (
            <div className="banner banner-critical" role="alert" style={{ marginBottom: 16 }}>
              <div className="banner-title">{error}</div>
            </div>
          ) : done && DONE[done] ? (
            <div className="banner banner-good" role="status" style={{ marginBottom: 16 }}>
              <div className="banner-title">{DONE[done]}</div>
            </div>
          ) : null}
          {shipping?.ok ? (
          <section className="bindle-surface bindle-surface-flush" aria-labelledby="ship-h" style={{ marginBottom: 16 }}>
              <div className="section-title section-title-rich">
                <div className="section-title-copy">
                  <h2 id="ship-h" className="h-icon">
                    <LayersIcon />
                    Shipping{' '}
                    <Help>
                      Approved skills reach this agent only after it opts in. The SDKs fetch them in the background and load them with
                      bindle.skills.relevant() and bindle.skills.load(). Bindle measures each release hourly against runs without it and rolls a
                      clearly worse one back. Kill switches take effect within one SDK config poll (about a minute).
                    </Help>
                  </h2>
                  <span className="sub">Manage approved skills and their rollout state.</span>
                </div>
                <div className="section-title-actions">
                  <form action={shipSettingsAction}>
                    <input type="hidden" name="agent" value={agent} />
                    <input type="hidden" name="ship" value={String(!shipping.data.settings.ship)} />
                    <input type="hidden" name="kill_all" value={String(shipping.data.settings.kill_all)} />
                    <Button
                      type="submit"
                      variant={shipping.data.settings.ship ? 'secondary' : 'primary'}
                      size="sm"
                      className="agent-action-button"
                    >
                      {shipping.data.settings.ship ? <ShieldIcon /> : <SparklesIcon />}
                      {shipping.data.settings.ship ? 'Stop shipping' : 'Enable shipping'}
                    </Button>
                  </form>
                  {shipping.data.settings.ship ? (
                    <form action={shipSettingsAction}>
                      <input type="hidden" name="agent" value={agent} />
                      <input type="hidden" name="ship" value="true" />
                      <input type="hidden" name="kill_all" value={String(!shipping.data.settings.kill_all)} />
                      <Button type="submit" variant="secondary" size="sm" className="agent-action-button">
                        <ShieldIcon />
                        {shipping.data.settings.kill_all ? 'Enable all skills' : 'Disable all skills'}
                      </Button>
                    </form>
                  ) : null}
                </div>
              </div>
              <div style={{ padding: '0 18px 12px' }}>
                <p style={{ margin: '4px 0 8px' }}>{shippingSentence(agent, shipping.data.settings, shipping.data.releases)}</p>
              </div>
              {shipping.data.releases.length === 0 ? (
                <div className="empty">No approved skills yet. A skill ships once it is proven and its owner approves it.</div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <AgentTable ariaLabel="Skill releases">
                    <Table.Header>
                        <Table.Column isRowHeader>Skill</Table.Column>
                        <Table.Column>Release</Table.Column>
                        <Table.Column>State</Table.Column>
                        <Table.Column>Measured</Table.Column>
                        <Table.Column aria-label="Actions" />
                    </Table.Header>
                    <Table.Body>
                      {shipping.data.releases.map((r) => {
                        const killed = shipping.data.settings.killed.includes(r.path);
                        return (
                          <Table.Row key={`${r.path}@${r.release}`}>
                            <Table.Cell>
                              <Link href={noteHref(agent, r.path)} className="mono">
                                {r.path}
                              </Link>
                            </Table.Cell>
                            <Table.Cell>{r.release}</Table.Cell>
                            <Table.Cell>{releaseState(r, shipping.data.settings.killed)}</Table.Cell>
                            <Table.Cell>{r.state === 'active' ? measurementLine(r.measurement) : ''}</Table.Cell>
                            <Table.Cell>
                              {r.serving ? (
                                <form action={killSkillAction}>
                                  <input type="hidden" name="agent" value={agent} />
                                  <input type="hidden" name="path" value={r.path} />
                                  <input type="hidden" name="killed" value={String(!killed)} />
                                  <Button type="submit" variant="secondary" size="sm" className="agent-action-button">
                                    <ShieldIcon />
                                    {killed ? 'Enable' : 'Disable'}
                                  </Button>
                                </form>
                              ) : null}
                            </Table.Cell>
                          </Table.Row>
                        );
                      })}
                    </Table.Body>
                  </AgentTable>
                </div>
              )}
            </section>
          ) : null}

          <section className="bindle-surface bindle-surface-flush" aria-labelledby="vault-h" style={{ marginBottom: 16 }}>
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <h2 id="vault-h" className="h-icon">
                  <LayersIcon />
                  Knowledge vault{' '}
                  <Help>
                    Markdown notes for this agent: skills, lessons, incident write-ups and notes, linked with [[links]]. Every change is versioned and, with the
                    ledger on, written to the agent&apos;s ledger. Sync with your repository: bindle vault pull and bindle vault push.
                  </Help>
                </h2>
                <span className="sub">Versioned notes and skills for this agent.</span>
              </div>
              <RouteButton
                href={`/console-api/agents/vault/export?${new URLSearchParams({ agent }).toString()}`}
                variant="secondary"
                size="sm"
                className="agent-action-button"
              >
                Export as a folder (zip)
              </RouteButton>
            </div>
            {notes.length === 0 ? (
              <div className="empty">No notes yet. Push a drafted skill or a note with the CLI, or add one below.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <AgentTable ariaLabel="Knowledge vault notes">
                  <Table.Header>
                      <Table.Column isRowHeader>Note</Table.Column>
                      <Table.Column>Kind</Table.Column>
                      <Table.Column>Status</Table.Column>
                      <Table.Column>Scan</Table.Column>
                      <Table.Column>Version</Table.Column>
                      <Table.Column>Changed</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {notes.map((n) => (
                      <Table.Row key={n.path}>
                        <Table.Cell>
                          <Link href={noteHref(agent, n.path)} className="mono">
                            {n.path}
                          </Link>
                        </Table.Cell>
                        <Table.Cell>{n.kind}</Table.Cell>
                        <Table.Cell>{n.status ? STATUS_LABEL[n.status] : '—'}</Table.Cell>
                        <Table.Cell>{isFlagged(n) ? (n.reviewed_sha256 === n.sha256 ? '✓ Cleared by a reviewer' : '! Flagged') : '✓ Clean'}</Table.Cell>
                        <Table.Cell>{n.version}</Table.Cell>
                        <Table.Cell>{formatRelative(n.updated_at, now)}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </AgentTable>
              </div>
            )}
            <form className="learning-note-form" action="/agents/learning/note" method="get">
              <input type="hidden" name="agent" value={agent} />
              <label className="sub" htmlFor="new-note">
                New note at
              </label>
              <Input
                id="new-note"
                name="path"
                required
                variant="secondary"
                className="learning-note-input"
                placeholder="notes/incident-2026-11.md"
                pattern="[a-z0-9][a-z0-9._\-]*(/[A-Za-z0-9][A-Za-z0-9._\-]*)*\.md"
              />
              <input type="hidden" name="new" value="1" />
              <Button type="submit" variant="secondary" size="sm" className="agent-action-button">
                <SparklesIcon />
                Create note
              </Button>
            </form>
          </section>

          {graph && graph.nodes.length > 1 ? (
            <section className="bindle-surface" aria-labelledby="graph-h">
              <h2 id="graph-h" style={{ marginTop: 0 }}>
                Links <Help>Notes and what they link to: other notes, runs, tools and agents. Select a node to open it.</Help>
              </h2>
              <VaultGraph graph={graph} agent={agent} />
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
