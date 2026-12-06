import Link from 'next/link';
import { Card, Table } from '@heroui/react';
import { ShieldIcon } from '@/components/Icons';
import { ConsoleTable } from '@/components/ConsoleTable';
import { ApiErrorPanel, Help, settle } from '@/components/ui';
import { PageHeader } from '@/components/PageHeader';
import { EvalsNav } from '@/components/EvalsNav';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatRelative } from '@/lib/format';
import { EvaluatePolicyForm, PolicyExceptionForm } from '../PolicyForms';

export const dynamic = 'force-dynamic';

export default async function PolicyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireSession(`/evals/policies/${id}`);
  const [me, policy] = await Promise.all([settle(api.me()), settle(api.releasePolicy(id))]);
  const canEdit = me.ok && me.data.can_manage_keys;
  return (
    <div className="heroui-quality-route">
      <PageHeader icon={<ShieldIcon />} eyebrow="Evals / Release policies" title={policy.ok ? policy.data.policy.name : 'Release policy'} description={policy.ok ? `Version ${policy.data.policy.version} · ${policy.data.policy.owner}` : 'Reusable release gate details.'} breadcrumb={<Link href="/evals/policies">Release policies</Link>} />
      <EvalsNav current="/evals/policies" />
      <div className="workspace-page">
        {!policy.ok ? <ApiErrorPanel error={policy.error} /> : (
          <>
            <Card className="quality-section-card" variant="default">
              <section aria-labelledby="rules-h">
                <div className="section-title section-title-rich">
                  <div className="section-title-copy">
                    <h2 id="rules-h" className="h-icon"><ShieldIcon /> Gate rules <Help>These rules are evaluated deterministically against the proof pack. Missing evidence remains a failure, never an inferred pass.</Help></h2>
                    <span className="sub">Schema {policy.data.policy.schema} · expires {policy.data.policy.expires_at ? formatRelative(policy.data.policy.expires_at) : 'never'}</span>
                  </div>
                </div>
                <div className="policy-rule-list">{Object.entries(policy.data.policy.rules).filter(([, enabled]) => enabled).map(([rule]) => <span className="chip" key={rule}>{rule.replaceAll('_', ' ')}</span>)}</div>
              </section>
            </Card>
            <Card className="quality-section-card" variant="default">
              <section aria-labelledby="evaluate-h">
                <div className="section-title section-title-rich">
                  <div className="section-title-copy">
                    <h2 id="evaluate-h">Evaluate a proof</h2>
                    <span className="sub">Run the same deterministic gate used by CI. Exceptions are never applied unless selected.</span>
                  </div>
                </div>
                <div className="policy-create"><EvaluatePolicyForm policyId={policy.data.policy.id} exceptions={policy.data.exceptions} /></div>
              </section>
            </Card>
            <Card className="quality-section-card" variant="default">
              <section aria-labelledby="exceptions-h">
                <div className="section-title section-title-rich">
                  <div className="section-title-copy">
                    <h2 id="exceptions-h">Explicit exceptions</h2>
                    <span className="sub">Every exception has a scope, reason, approver, and expiry.</span>
                  </div>
                </div>
                {canEdit ? <div className="policy-create"><PolicyExceptionForm policyId={policy.data.policy.id} /></div> : null}
                {policy.data.exceptions.length === 0 ? <div className="empty">No exceptions recorded.</div> : (
                  <ConsoleTable ariaLabel="Policy exceptions" className="quality-table">
                    <Table.Header>
                      <Table.Column isRowHeader>Scope</Table.Column>
                      <Table.Column>Reason</Table.Column>
                      <Table.Column>Approved by</Table.Column>
                      <Table.Column>Expires</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {policy.data.exceptions.map((exception) => (
                        <Table.Row key={exception.id} id={exception.id}>
                          <Table.Cell>{exception.scope}</Table.Cell>
                          <Table.Cell>{exception.reason}</Table.Cell>
                          <Table.Cell>{exception.approved_by}</Table.Cell>
                          <Table.Cell>{formatRelative(exception.expires_at)}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </ConsoleTable>
                )}
                <p className="sub policy-note">API and CI evaluate this policy with the same deterministic proof rules. An available exception is only informational until explicitly selected by the caller.</p>
              </section>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
