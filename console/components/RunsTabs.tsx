import { PageTabs } from './PageTabs';

const TABS = [
  { href: '/runs', label: 'Runs', icon: 'runs' },
  { href: '/sessions', label: 'Sessions', icon: 'chat' },
  { href: '/search', label: 'Search', icon: 'search' },
] as const;

/** Runs, sessions and search are three views of the same data. */
export function RunsTabs({ current }: { current: (typeof TABS)[number]['href'] }) {
  return (
    <PageTabs
      current={current}
      items={TABS}
      contextLabel="Run views"
      contextDetail="Inspect execution data"
      ariaLabel="Run views"
      className="bindle-page-tabs-compact"
    />
  );
}
