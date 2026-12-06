import Link from 'next/link';
import { Button, Card } from '@heroui/react';
import { Table } from '@heroui/react';
import { ShieldIcon } from '@/components/Icons';
import { ConsoleTable } from '@/components/ConsoleTable';
import { ApiErrorPanel, Help, settle } from '@/components/ui';
import { PageHeader } from '@/components/PageHeader';
import { EvalsNav } from '@/components/EvalsNav';
import { RouteButton } from '@/components/RouteButton';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { formatRelative } from '@/lib/format';
import { NewPolicyForm } from './PolicyForms';
import { QualityDialog } from '../Forms';

export const dynamic = 'force-dynamic';

export default async function PoliciesPage() {
  await requireSession('/evals/policies');
  const [me, policies] = await Promise.all([settle(api.me()), settle(api.releasePolicies())]);
  const canEdit = me.ok && me.data.can_manage_keys;
  return (
    <div className="heroui-quality-route">
      <PageHeader icon={<ShieldIcon />} eyebrow="Evals" title="Release policies" description="Reusable, versioned gates for evidence-backed release decisions." />
      <EvalsNav current="/evals/policies" />
      <div className="workspace-page">
        <Card className="quality-section-card" variant="default">
          <section aria-labelledby="policy-h">
            <div className="section-title section-title-rich">
              <div className="section-title-copy">
                <h2 id="policy-h" className="h-icon"><ShieldIcon /> Policy registry <Help>Policies use the same bindle.proof-policy schema as the CI proof command. Versions are immutable; exceptions are explicit and expire.</Help></h2>
                <span className="sub">{policies.ok ? `${policies.data.policies.length} version${policies.data.policies.length === 1 ? '' : 's'} registered` : 'Configuration unavailable'}</span>
              </div>
            </div>
            {canEdit ? (
              <div className="policy-create">
                <QualityDialog
                  eyebrow="Release policy"
                  title="Create a policy version"
                  description="Define the evidence and approval gates required before release."
                  trigger={(
                    <Button type="button" variant="primary" className="quality-action-button">
                      Create policy
                    </Button>
                  )}
                >
                  <NewPolicyForm />
                </QualityDialog>
              </div>
            ) : <p className="sub policy-note">Only owners and admins can create policies or record exceptions.</p>}
            {!policies.ok ? <div style={{ padding: 18 }}><ApiErrorPanel error={policies.error} /></div> : policies.data.policies.length === 0 ? (
              <div className="empty">No release policies registered.</div>
            ) : (
              <ConsoleTable ariaLabel="Release policies" className="quality-table">
                <Table.Header>
                  <Table.Column isRowHeader>Policy</Table.Column>
                  <Table.Column>Owner</Table.Column>
                  <Table.Column>Version</Table.Column>
                  <Table.Column>Expires</Table.Column>
                  <Table.Column>Actions</Table.Column>
                </Table.Header>
                <Table.Body>
                  {policies.data.policies.map((policy) => (
                    <Table.Row key={policy.id} id={policy.id}>
                      <Table.Cell><b>{policy.name}</b>{policy.description ? <div className="sub">{policy.description}</div> : null}</Table.Cell>
                      <Table.Cell>{policy.owner}</Table.Cell>
                      <Table.Cell>v{policy.version}</Table.Cell>
                      <Table.Cell>{policy.expires_at ? formatRelative(policy.expires_at) : '—'}</Table.Cell>
                      <Table.Cell><Link href={`/evals/policies/${policy.id}`}>View policy →</Link></Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </ConsoleTable>
            )}
          </section>
        </Card>
      </div>
    </div>
  );
}
