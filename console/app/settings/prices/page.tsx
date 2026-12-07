import { ApiErrorPanel, settle } from '@/components/ui';
import { ConsoleTable } from '@/components/ConsoleTable';
import { SettingsSectionHeader } from '@/components/SettingsSectionHeader';
import { Card, Table } from '@heroui/react';
import { ApiError, api } from '@/lib/api';
import { one } from '@/lib/ids';
import { requireSession } from '@/lib/auth';
import { PricesForm } from './PricesForm';

export const dynamic = 'force-dynamic';

export default async function PricesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession('/settings/prices');
  const region = (one((await searchParams).aws_region) ?? '').trim().toLowerCase();
  const [me, prices, models, awsRes] = await Promise.all([
    settle(api.me()),
    settle(api.prices()),
    settle(api.models('7d')),
    region ? settle(api.awsPrices(region)) : Promise.resolve(undefined),
  ]);
  const aws = !region || !awsRes ? undefined : awsRes.ok ? awsRes.data : { region, error: awsRes.error instanceof ApiError && awsRes.error.status === 400 ? awsRes.error.message : 'Could not read the AWS price list. Try again later.' };
  const canEdit = me.ok && me.data.can_manage_keys;
  return (
    <>
      <div className="section-intro">
        <SettingsSectionHeader
          eyebrow="Cost governance"
          title="Model prices"
          description={<>Enter what you actually pay, including negotiated, batch, Bedrock, Vertex, Azure, or self-hosted pricing. Historical costs never change after saving.</>}
        />
      </div>
      {!prices.ok ? (
        <ApiErrorPanel error={prices.error} />
      ) : (
        <>
          {!canEdit ? (
            <div className="notice" role="note" style={{ marginBottom: 16 }}>
              <span aria-hidden="true">ⓘ</span>
              <div>Only owners and admins can change model prices.</div>
            </div>
          ) : null}
          <form id="aws-region" method="get" action="/settings/prices" />
          <Card className="settings-surface-card settings-surface-card-flush" variant="default" aria-labelledby="prices-h">
            <div className="section-title settings-resource-header">
              <div>
                <h2 id="prices-h">Workspace prices</h2>
                <span className="sub">{prices.data.prices.length} configured · USD per million tokens</span>
              </div>
              <PricesForm data={prices.data} models={models.ok ? models.data.models : []} canEdit={canEdit} aws={aws} />
            </div>
            {prices.data.prices.length === 0 ? (
              <div className="empty">No workspace prices configured yet. Add a model price to replace list-price estimates.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <ConsoleTable ariaLabel="Workspace model prices">
                  <Table.Header>
                    <Table.Column isRowHeader>Provider</Table.Column>
                    <Table.Column>Model</Table.Column>
                    <Table.Column>Input / MTok</Table.Column>
                    <Table.Column>Output / MTok</Table.Column>
                    <Table.Column>Cached input</Table.Column>
                    <Table.Column>Note</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {prices.data.prices.map((price) => (
                      <Table.Row key={`${price.provider}/${price.model}`} id={`${price.provider}/${price.model}`}>
                        <Table.Cell>{price.provider || 'Any provider'}</Table.Cell>
                        <Table.Cell><code>{price.model}</code></Table.Cell>
                        <Table.Cell>${price.input_per_mtok}</Table.Cell>
                        <Table.Cell>${price.output_per_mtok}</Table.Cell>
                        <Table.Cell>{price.cached_input_per_mtok === null ? 'Unknown' : `$${price.cached_input_per_mtok}`}</Table.Cell>
                        <Table.Cell><span className="sub">{price.note || '—'}</span></Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </ConsoleTable>
              </div>
            )}
          </Card>
        </>
      )}
    </>
  );
}
