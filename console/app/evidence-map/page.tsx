import Link from 'next/link';
import { Button } from '@heroui/react';
import { LayersIcon, SlidersIcon } from '@/components/Icons';
import { ApiErrorPanel, Help, settle } from '@/components/ui';
import { RouteButton } from '@/components/RouteButton';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import type { EvidenceMapNode } from '@/lib/evidence-map';
import { formatCount, formatTime } from '@/lib/format';
import { WorkflowSpine } from '@/components/WorkflowSpine';
import { PageHeader } from '@/components/PageHeader';
import { EvalsNav } from '@/components/EvalsNav';

export const dynamic = 'force-dynamic';

const COLUMNS: { label: string; kinds: EvidenceMapNode['kind'][] }[] = [
  { label: 'Detect', kinds: ['incident'] },
  { label: 'Review evidence', kinds: ['evidence', 'review'] },
  { label: 'Preserve', kinds: ['dataset'] },
  { label: 'Evaluate', kinds: ['eval', 'evaluator'] },
  { label: 'Compare', kinds: ['experiment'] },
  { label: 'Release', kinds: ['release'] },
  { label: 'Prove', kinds: ['proof'] },
];

function statusLabel(status: EvidenceMapNode['status']): string {
  switch (status) {
    case 'complete':
      return 'Complete';
    case 'blocked':
      return 'Blocked';
    case 'current':
      return 'Next';
    default:
      return 'Pending';
  }
}

function proofBadgeClass(decision: string): string {
  if (decision === 'approved') return 'badge badge-ok';
  if (decision === 'blocked') return 'badge badge-failed';
  return 'badge badge-warn';
}

export default async function EvidenceMapPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession('/evidence-map');
  const sp = await searchParams;
  const requested = typeof sp.dataset === 'string' ? sp.dataset : '';
  const agent = typeof sp.agent === 'string' ? sp.agent : '';
  const version = typeof sp.version === 'string' ? sp.version : '';
  const experiment = typeof sp.experiment === 'string' ? sp.experiment : '';
  const revision = typeof sp.revision === 'string' ? sp.revision : '';
  const compareProof = typeof sp.compare_proof === 'string' ? sp.compare_proof : '';
  const hasFilters = Boolean(agent || version || experiment || revision);
  const filterCount = [agent, version, experiment, revision].filter(Boolean).length;
  const datasets = await settle(api.datasets());
  const selected = datasets.ok
    ? requested
      ? datasets.data.datasets.find((dataset) => dataset.id === requested)
      : datasets.data.datasets[0]
    : undefined;
  const map = selected ? await settle(api.evidenceMap(selected.id, { agent, version, experiment, revision })) : undefined;
  const diff = map?.ok && compareProof && map.data.proof && map.data.proof.id !== compareProof
    ? await settle(api.proofDiff(map.data.proof.id, compareProof))
    : undefined;

  return (
    <>
      <PageHeader
        icon={<LayersIcon />}
        eyebrow="Evals"
        title="Evidence map"
        description="Follow the proof from a production failure to a release decision."
      />
      <EvalsNav current="/evidence-map" />
      {selected ? <WorkflowSpine current="evidence" datasetId={selected.id} /> : null}

      <div className="workspace-page">
      {!datasets.ok ? <ApiErrorPanel error={datasets.error} /> : datasets.data.datasets.length === 0 ? (
        <section className="panel empty">
          Create a dataset from a failure or review case before opening an evidence map.
          <div style={{ marginTop: 12 }}><RouteButton href="/evals/from-problems" variant="primary">Create a dataset</RouteButton></div>
        </section>
      ) : (
        <>
          <section className="panel panel-flush evidence-map-picker" aria-labelledby="map-dataset-heading">
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <h2 id="map-dataset-heading">Dataset <Help>The preserved evidence collection this map follows. Selecting another dataset changes the map, not the stored evidence.</Help></h2>
                <span className="sub">{datasets.data.datasets.length} available.</span>
              </div>
              {selected ? <RouteButton href={`/evals/datasets/${selected.id}`} variant="secondary" size="sm">Open dataset</RouteButton> : null}
            </div>
            <nav className="chips" aria-label="Evidence map datasets">
              {datasets.data.datasets.map((dataset) => (
                <Link
                  key={dataset.id}
                  href={`/evidence-map?dataset=${dataset.id}`}
                  className="chip"
                  aria-current={dataset.id === selected?.id ? 'true' : undefined}
                >
                  {dataset.name} · {formatCount(dataset.items)}
                </Link>
              ))}
            </nav>
          </section>

          {selected ? (
            <details className="panel panel-flush evidence-map-filters" open={hasFilters}>
              <summary className="section-title evidence-map-filter-summary">
                <div className="section-title-copy">
                  <h2 id="map-filters-heading" className="h-icon">
                    <SlidersIcon />
                    Scope the map
                    <Help>Filters narrow the investigation view only. They do not edit the dataset or change release evidence.</Help>
                  </h2>
                  <span className="sub">
                    {hasFilters ? `${filterCount} filter${filterCount === 1 ? '' : 's'} active for this investigation.` : 'Optional filters; the default map shows all stored evidence.'}
                  </span>
                </div>
                <span className="section-title-actions">
                  {hasFilters ? <span className="badge badge-accent">{filterCount} active</span> : null}
                  <span className="evidence-map-filter-trigger" aria-hidden="true">
                    {hasFilters ? 'Hide filters' : 'Filter map'} <span className="evidence-map-filter-chevron">▾</span>
                  </span>
                </span>
              </summary>
              <div className="evidence-map-filter-body">
              <form id="evidence-map-filter-form" method="get" className="evidence-map-filter-form">
                <input type="hidden" name="dataset" value={selected.id} />
                <label>
                  <span className="sub">Agent</span>
                  <input name="agent" defaultValue={agent} placeholder="refund-agent" />
                </label>
                <label>
                  <span className="sub">Version</span>
                  <input name="version" defaultValue={version} placeholder="v2" />
                </label>
                <label>
                  <span className="sub">Dataset revision</span>
                  <input name="revision" defaultValue={revision} inputMode="numeric" placeholder="Any" />
                </label>
                <label>
                  <span className="sub">Experiment ID</span>
                  <input name="experiment" defaultValue={experiment} placeholder="ex_…" />
                </label>
                <div className="evidence-map-filter-actions">
                  {hasFilters ? <RouteButton href={`/evidence-map?dataset=${selected.id}`} variant="secondary" size="sm">Clear filters</RouteButton> : null}
                  <Button type="submit" variant="primary" size="sm">Apply filters</Button>
                </div>
              </form>
              </div>
            </details>
          ) : null}

          {!map ? null : !map.ok ? <ApiErrorPanel error={map.error} /> : (
            <>
              <section className="panel evidence-map-summary" aria-labelledby="map-summary-heading">
                <div>
                  <div className="sub">Current step: {map.data.current_step}</div>
                  <h2 id="map-summary-heading">{map.data.next_action}</h2>
                  <p className="sub">
                    This map is built from stored evidence. It does not infer a verdict or replace the CI release gate.
                  </p>
                </div>
                <div className="evidence-map-facts">
                  <span><b>{map.data.dataset.revision}</b><small>revision</small></span>
                  <span><b>{map.data.dataset.items}</b><small>runs</small></span>
                  <span><b>{formatTime(map.data.dataset.created_at)}</b><small>created</small></span>
                </div>
              </section>

              {map.data.proof ? (
                <section className="panel evidence-proof-panel" aria-labelledby="proof-summary-heading">
                  <div className="section-title">
                    <div>
                      <h2 id="proof-summary-heading">Proof Pack <Help>A payload-free summary of the evidence bound to a release decision, including what is complete and what is still missing.</Help></h2>
                      <p className="sub">The release decision and its evidence, summarized in one place.</p>
                    </div>
                    <span className={proofBadgeClass(map.data.proof.decision)}>{map.data.proof.decision}</span>
                  </div>
                  <div className="evidence-proof-grid">
                    <div><span className="sub">Completeness</span><b>{map.data.proof.completeness}</b></div>
                    <div><span className="sub">Contract evidence</span><b>{map.data.proof.contract_status}</b></div>
                    <div><span className="sub">Outcome evidence</span><b>{map.data.proof.outcome_status}</b></div>
                    <div><span className="sub">Latest outcome</span><b>{map.data.proof.outcome_latest_at ? formatTime(map.data.proof.outcome_latest_at) : 'Not observed'}</b></div>
                    <div><span className="sub">Reconciliation</span><b>{map.data.proof.reconciliation_status}</b></div>
                    <div><span className="sub">Proof ID</span><code>{map.data.proof.id}</code></div>
                  </div>
                  <p className="sub evidence-proof-reason">{map.data.proof.reason}</p>
                  {map.data.proof.outcome_reversal_count ? (
                    <p className="evidence-proof-reason">
                      {map.data.proof.outcome_reversal_count} reversal outcome{map.data.proof.outcome_reversal_count === 1 ? '' : 's'} observed
                      {map.data.proof.outcome_reversal_names?.length ? `: ${map.data.proof.outcome_reversal_names.join(', ')}` : '.'}
                    </p>
                  ) : null}
                  {map.data.proof.contradictions.length > 0 ? (
                    <div className="evidence-proof-missing" role="alert">
                      <strong>Contradictory evaluator evidence</strong>
                      <ul>
                        {map.data.proof.contradictions.map((contradiction) => (
                          <li key={contradiction}>{contradiction}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {map.data.proof.missing_evidence.length > 0 ? (
                    <div className="evidence-proof-missing" role="status">
                      <strong>Missing evidence</strong>
                      <ul>
                        {map.data.proof.missing_evidence_links.map((item) => (
                          <li key={item.key}>
                            <Link href={item.href}>{item.label}</Link>
                            <span className="sub"> — {item.key}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : <p className="evidence-proof-complete">All required evidence is present for this proof.</p>}
                </section>
              ) : null}

              {map.data.proof ? (
                <section className="panel proof-diff-panel" aria-labelledby="proof-diff-heading">
                  <div className="section-title">
                    <div>
                      <h2 id="proof-diff-heading">Compare Proof Packs</h2>
                      <p className="sub">Compare immutable evidence metadata without exposing stored payloads.</p>
                    </div>
                  </div>
                  <form method="get" className="proof-diff-form">
                    <input type="hidden" name="dataset" value={selected?.id ?? ''} />
                    {agent ? <input type="hidden" name="agent" value={agent} /> : null}
                    {version ? <input type="hidden" name="version" value={version} /> : null}
                    {experiment ? <input type="hidden" name="experiment" value={experiment} /> : null}
                    {revision ? <input type="hidden" name="revision" value={revision} /> : null}
                    <label>
                      <span className="sub">Other Proof ID</span>
                      <input name="compare_proof" defaultValue={compareProof} placeholder="proof_…" pattern="proof_[0-9a-f]{20}" />
                    </label>
                    <Button type="submit" variant="secondary" size="sm">Compare</Button>
                  </form>
                  {diff && !diff.ok ? <ApiErrorPanel error={diff.error} /> : null}
                  {diff?.ok ? (
                    <div className="proof-diff-result" role="status">
                      <strong>{diff.data.evidence_changed ? 'Evidence changed' : 'Evidence hashes match'}</strong>
                      <span className="sub">
                        {diff.data.changes.length
                          ? `${diff.data.changes.length} section${diff.data.changes.length === 1 ? '' : 's'} changed.`
                          : 'No recorded sections changed.'}
                      </span>
                      {diff.data.changes.length ? (
                        <ul>
                          {diff.data.changes.map((change) => <li key={change.field}>{change.field} · {change.kind}</li>)}
                        </ul>
                      ) : null}
                      {diff.data.missing_evidence.length ? <span className="sub">Evidence mentioned by either pack: {diff.data.missing_evidence.join(', ')}.</span> : null}
                    </div>
                  ) : null}
                </section>
              ) : null}

              <section className="panel evidence-map-panel" aria-labelledby="map-heading">
                <div className="section-title">
                  <h2 id="map-heading">Failure to release <Help>Each node is a recorded relationship between the failure, its evidence, the evaluation, the comparison and the release decision.</Help></h2>
                  <span className="sub">Select any node to inspect its evidence</span>
                </div>
                <div className="evidence-map-grid" role="group" aria-label="Evidence map stages">
                  {COLUMNS.map((column) => {
                    const nodes = map.data.nodes.filter((node) => column.kinds.includes(node.kind));
                    return (
                      <div className="evidence-map-column" key={column.label}>
                        <div className="evidence-map-column-label">{column.label}</div>
                        <div className="evidence-map-column-nodes">
                          {nodes.length === 0 ? <div className="evidence-map-empty">No record yet</div> : nodes.map((node) => (
                            <a key={node.id} href={node.href || '#'} className={`evidence-map-node evidence-map-node-${node.status}`}>
                              <span className="evidence-map-node-status">{statusLabel(node.status)}</span>
                              <strong>{node.label}</strong>
                              <span>{node.detail}</span>
                            </a>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="panel panel-flush" aria-labelledby="provenance-heading">
                <div className="section-title">
                  <h2 id="provenance-heading">Provenance <Help>Recorded links showing how this evidence was produced. Provenance is descriptive; it does not create a verdict.</Help></h2>
                  <span className="sub">{map.data.edges.length} recorded relationships</span>
                </div>
                <ol className="evidence-map-provenance">
                  {map.data.edges.map((edge) => {
                    const from = map.data.nodes.find((node) => node.id === edge.from);
                    const to = map.data.nodes.find((node) => node.id === edge.to);
                    return (
                      <li key={`${edge.from}-${edge.to}-${edge.reason}`}>
                        <span>{from?.label || edge.from}</span>
                        <span aria-hidden="true">→</span>
                        <span>{to?.label || edge.to}</span>
                        <small>{edge.reason}</small>
                      </li>
                    );
                  })}
                </ol>
              </section>
            </>
          )}
        </>
      )}
      </div>
    </>
  );
}
