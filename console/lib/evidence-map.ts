import type { Dataset } from './evals';

export interface EvidenceMapNode {
  id: string;
  kind: 'incident' | 'evidence' | 'review' | 'dataset' | 'eval' | 'evaluator' | 'experiment' | 'release' | 'proof';
  label: string;
  detail: string;
  status: 'complete' | 'current' | 'pending' | 'blocked';
  href?: string;
}

export interface EvidenceMapEdge {
  from: string;
  to: string;
  reason: string;
}

export interface EvidenceProofSummary {
  id: string;
  completeness: string;
  decision: string;
  reason: string;
  contract_status: string;
  outcome_status: string;
  outcome_latest_at?: string;
  outcome_reversal_count?: number;
  outcome_reversal_names?: string[];
  reconciliation_status: string;
  contradictions: string[];
  evidence_sha256: string;
  missing_evidence: string[];
  missing_evidence_links: { key: string; label: string; href: string }[];
}

export interface EvidenceMap {
  dataset: Dataset;
  current_step: string;
  next_action: string;
  proof?: EvidenceProofSummary;
  nodes: EvidenceMapNode[];
  edges: EvidenceMapEdge[];
}

export interface ProofDiff {
  left_proof_id: string;
  right_proof_id: string;
  evidence_changed: boolean;
  changes: { field: string; kind: 'changed' | 'added' | 'removed' }[];
  missing_evidence: string[];
}
