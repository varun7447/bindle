import { PageTabs } from './PageTabs';

const VIEWS = [
  { href: '/evals', label: 'Overview', detail: 'Checks and datasets', icon: 'check' },
  { href: '/evidence-map', label: 'Evidence map', detail: 'Trace proof to release', icon: 'layers' },
  { href: '/evals/datasets', label: 'Datasets', detail: 'Preserve and re-check runs', icon: 'layers' },
  { href: '/evals/experiments', label: 'Experiment room', detail: 'Compare versions', icon: 'chart' },
  { href: '/evals/policies', label: 'Policies', detail: 'Reusable release gates', icon: 'shield' },
] as const;

export function EvalsNav({ current }: { current: (typeof VIEWS)[number]['href'] }) {
  return <PageTabs current={current} items={VIEWS} contextLabel="Evals workspace" contextDetail="Failure → release" ariaLabel="Evals workspace" />;
}
