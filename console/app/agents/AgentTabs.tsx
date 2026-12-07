import { PageTabs } from '@/components/PageTabs';

/** Overview / Ledger / Learning switch on the Agents pages. Each extra view
 * is shown only when the workspace has its feature (operator-set flags). */
export function AgentTabs({
  agent,
  current,
  ledger = true,
  learning = false,
}: {
  agent?: string;
  current: 'overview' | 'ledger' | 'learning';
  ledger?: boolean;
  learning?: boolean;
}) {
  const q = agent !== undefined ? `?${new URLSearchParams({ agent }).toString()}` : '';
  const items = [
    { href: `/agents${q}`, label: 'Overview', detail: 'Performance and quality', icon: 'activity' },
    ...(ledger ? [{ href: `/agents/ledger${q}`, label: 'Ledger', detail: 'Audit trail and integrity', icon: 'layers' as const }] : []),
    ...(learning ? [{ href: `/agents/learning${q}`, label: 'Learning', detail: 'Lessons and skills', icon: 'sparkles' as const }] : []),
  ] as const;

  return (
    <PageTabs
      current={current === 'overview' ? `/agents${q}` : current === 'ledger' ? `/agents/ledger${q}` : `/agents/learning${q}`}
      items={items}
      contextLabel="Agent workspace"
      contextDetail="Choose a lens"
      ariaLabel="Agent views"
    />
  );
}
