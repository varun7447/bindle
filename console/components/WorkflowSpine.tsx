import Link from 'next/link';
import { WorkflowCard } from './DesignSystem';

export type WorkflowStage = 'detect' | 'evidence' | 'dataset' | 'eval' | 'compare' | 'release';

const STAGES: { id: WorkflowStage; label: string; detail: string }[] = [
  { id: 'detect', label: 'Detect', detail: 'Find the failure' },
  { id: 'evidence', label: 'Review evidence', detail: 'Open the run' },
  { id: 'dataset', label: 'Create dataset', detail: 'Keep the case' },
  { id: 'eval', label: 'Add eval', detail: 'Define “good”' },
  { id: 'compare', label: 'Compare version', detail: 'Check the fix' },
  { id: 'release', label: 'Release gate', detail: 'Approve in CI' },
];

function hrefFor(stage: WorkflowStage, traceId?: string, datasetId?: string, agent?: string): string {
  switch (stage) {
    case 'detect':
      return '/';
    case 'evidence':
      return traceId ? `/traces/${traceId}` : '/runs?status=failed';
    case 'dataset':
      return datasetId ? `/evals/datasets/${datasetId}` : '/evals';
    case 'eval':
      return '/evals#checks-h';
    case 'compare':
      return agent ? `/agents?agent=${encodeURIComponent(agent)}` : '/agents';
    case 'release':
      return '/evals#release-gate';
  }
}

export function WorkflowSpine({
  current,
  traceId,
  datasetId,
  agent,
}: {
  current: WorkflowStage;
  traceId?: string;
  datasetId?: string;
  agent?: string;
}) {
  const currentIndex = STAGES.findIndex((s) => s.id === current);

  return (
    <WorkflowCard className="workflow-spine" aria-label="Failure to release workflow">
      <div className="workflow-spine-title">
        <span className="workflow-spine-kicker">Workflow</span>
        <span>Failure → release</span>
        {datasetId ? <Link href={`/evidence-map?dataset=${datasetId}`} className="workflow-map-link">Evidence map →</Link> : null}
      </div>
      <ol className="workflow-steps">
        {STAGES.map((stage, index) => {
          const state = index < currentIndex ? 'is-complete' : index === currentIndex ? 'is-current' : 'is-next';
          return (
            <li key={stage.id} className={`workflow-step ${state}`}>
              <Link href={hrefFor(stage.id, traceId, datasetId, agent)} aria-current={stage.id === current ? 'step' : undefined}>
                <span className="workflow-step-number" aria-hidden="true">
                  {index < currentIndex ? '✓' : index + 1}
                </span>
                <span className="workflow-step-copy">
                  <span className="workflow-step-label">{stage.label}</span>
                  <span className="workflow-step-detail">{stage.detail}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </WorkflowCard>
  );
}
