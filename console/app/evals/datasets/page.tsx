import Link from 'next/link';
import { Card } from '@heroui/react';
import { DatasetsDataTable } from '@/components/DataTables';
import { LayersIcon } from '@/components/Icons';
import { RouteButton } from '@/components/RouteButton';
import { EvalsNav } from '@/components/EvalsNav';
import { PageHeader } from '@/components/PageHeader';
import { ApiErrorPanel, Help, settle } from '@/components/ui';
import { api } from '@/lib/api';
import { requireSession } from '@/lib/auth';
import { NewDatasetForm } from '../Forms';

export const dynamic = 'force-dynamic';

export default async function DatasetsPage() {
  await requireSession('/evals/datasets');
  const [datasets, me] = await Promise.all([settle(api.datasets()), settle(api.me())]);
  const canEdit = me.ok && me.data.can_manage_keys;
  const now = Date.now();

  return (
    <div className="heroui-quality-route">
      <PageHeader
        icon={<LayersIcon />}
        eyebrow="Evals"
        title="Datasets"
        description="Preserve important runs for checks and release comparisons."
      />
      <EvalsNav current="/evals/datasets" />

      <div className="workspace-page">
        <Card className="bindle-card-flush datasets-card" variant="default" aria-labelledby="datasets-heading">
          <div className="section-title section-title-rich">
            <div className="section-title-copy">
              <h2 id="datasets-heading">Preserved evidence <Help>A dataset is a durable copy of selected runs. It is the stable input for checks, comparisons and release evidence.</Help></h2>
              <span className="sub">Use production failures as cases, then re-run them against each version.</span>
            </div>
            <div className="section-title-actions">
              <RouteButton href="/evals/from-problems" variant="secondary" size="sm">Create from a failure</RouteButton>
              {canEdit && datasets.ok && datasets.data.datasets.length > 0 ? <NewDatasetForm placement="header" /> : null}
            </div>
          </div>
          {!datasets.ok ? (
            <div style={{ padding: 22 }}><ApiErrorPanel error={datasets.error} /></div>
          ) : datasets.data.datasets.length === 0 ? (
            canEdit ? <NewDatasetForm empty /> : <div className="empty">No datasets yet. Only owners and admins can create datasets.</div>
          ) : (
            <>
              <DatasetsDataTable datasets={datasets.data.datasets} now={now} />
            </>
          )}
        </Card>

        {!canEdit && datasets.ok && datasets.data.datasets.length === 0 ? (
          <div className="notice" role="note">Only owners and admins can create datasets.</div>
        ) : null}
      </div>
    </div>
  );
}
