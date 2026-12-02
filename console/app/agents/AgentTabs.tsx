import Link from 'next/link';
import { ActivityIcon, LayersIcon, SparklesIcon } from '@/components/Icons';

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
  return (
    <nav className="agent-view-nav" aria-label="Agent views">
      <div className="agent-view-nav-label">
        <span className="eyebrow">Agent workspace</span>
        <span>Choose a lens</span>
      </div>
      <Link className="agent-view-link" href={`/agents${q}`} aria-current={current === 'overview' ? 'true' : undefined}>
        <span className="agent-view-icon"><ActivityIcon /></span>
        <span><b>Overview</b><small>Performance and quality</small></span>
      </Link>
      {ledger ? (
        <Link className="agent-view-link" href={`/agents/ledger${q}`} aria-current={current === 'ledger' ? 'true' : undefined}>
          <span className="agent-view-icon"><LayersIcon /></span>
          <span><b>Ledger</b><small>Audit trail and integrity</small></span>
        </Link>
      ) : null}
      {learning ? (
        <Link className="agent-view-link" href={`/agents/learning${q}`} aria-current={current === 'learning' ? 'true' : undefined}>
          <span className="agent-view-icon"><SparklesIcon /></span>
          <span><b>Learning</b><small>Lessons and skills</small></span>
        </Link>
      ) : null}
    </nav>
  );
}
