import Link from 'next/link';
import { Card } from '@heroui/react';

type Metric = { label: string; value: string };

export function AgentScope({
  agents,
  agent,
  hrefForAgent,
  description = 'All performance, quality, cost, and governance data below is scoped to this agent.',
  metrics = [],
}: {
  agents: string[];
  agent?: string;
  hrefForAgent: (agent: string) => string;
  description?: string;
  metrics?: Metric[];
}) {
  if (agents.length === 0) return null;

  const orderedAgents = agent && agents.includes(agent) ? [agent, ...agents.filter((name) => name !== agent)] : agents;

  return (
    <Card className={`agent-scope heroui-agent-scope${metrics.length ? ' has-metrics' : ' no-metrics'}`} variant="default" aria-label="Active agent">
      <div className="agent-scope-heading">
        <span className="eyebrow">Active agent</span>
        <strong>{agent || 'Unnamed agent'}</strong>
        <span className="sub">{description}</span>
      </div>
      {metrics.length > 0 ? (
        <div className="agent-scope-metrics" aria-label="Agent summary">
          {metrics.map((metric) => (
            <div key={metric.label}>
              <b>{metric.value}</b>
              <span>{metric.label}</span>
            </div>
          ))}
        </div>
      ) : null}
      <nav className="agent-scope-picker" aria-label="Choose agent">
        {orderedAgents.map((name) => (
          <Link key={name || '(none)'} href={hrefForAgent(name)} aria-current={name === agent ? 'true' : undefined}>
            {name || 'Unnamed agent'}
          </Link>
        ))}
      </nav>
    </Card>
  );
}
