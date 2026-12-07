import Link from 'next/link';
import { Card } from '@heroui/react';
import type { TraceGraph } from '@/lib/links';

function nodeLabel(graph: TraceGraph, id: string): string {
  return graph.nodes.find((node) => node.id === id)?.label ?? 'Related run';
}

function nodeHref(graph: TraceGraph, id: string): string | undefined {
  return graph.nodes.some((node) => node.id === id) ? `/traces/${id}` : undefined;
}

export function TraceGraphPanel({ graph }: { graph: TraceGraph }) {
  return (
    <Card className="trace-graph-panel" variant="default" aria-labelledby="trace-graph-heading">
      <div className="trace-graph-heading">
        <div>
          <div className="sub">Cross-run execution evidence</div>
          <h2 id="trace-graph-heading">Trace graph</h2>
        </div>
        <span className="sub">
          {graph.nodes.length} run{graph.nodes.length === 1 ? '' : 's'} · {graph.edges.length} link{graph.edges.length === 1 ? '' : 's'}
        </span>
      </div>
      <div className="trace-graph-nodes" aria-label="Runs in this trace graph">
        {graph.nodes.map((node) => {
          const href = nodeHref(graph, node.id);
          const content = (
            <>
              <strong>{node.label}</strong>
              <span className="sub">
                {node.id === graph.root ? 'Current run' : node.run ? `${node.run.status === 'failed' ? 'Failed' : 'Stored run'} · ${node.run.steps} steps` : 'Run not stored'}
              </span>
            </>
          );
          return href ? (
            <Link key={node.id} href={href} className={`trace-graph-node${node.id === graph.root ? ' trace-graph-node-current' : ''}`}>
              {content}
            </Link>
          ) : (
            <div key={node.id} className="trace-graph-node">
              {content}
            </div>
          );
        })}
      </div>
      {graph.edges.length ? (
        <ul className="trace-graph-edges" aria-label="Trace graph links">
          {graph.edges.map((edge) => (
            <li key={edge.id}>
              <span>{nodeLabel(graph, edge.from)}</span>
              <span className="trace-graph-arrow" aria-hidden="true">→</span>
              <span>{nodeLabel(graph, edge.to)}</span>
              {edge.kind ? <span className="badge">{edge.kind}</span> : null}
              {edge.step_name ? <span className="sub">via {edge.step_name}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
