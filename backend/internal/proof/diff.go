package proof

import (
	"bytes"
	"encoding/json"
	"sort"
)

// PackDiff is a payload-free comparison of two immutable Proof Packs.
// It reports which evidence sections changed, never returning their contents.
type PackDiff struct {
	LeftProofID     string   `json:"left_proof_id"`
	RightProofID    string   `json:"right_proof_id"`
	EvidenceChanged bool     `json:"evidence_changed"`
	Changes         []Change `json:"changes,omitempty"`
	MissingEvidence []string `json:"missing_evidence,omitempty"`
}

type Change struct {
	Field string `json:"field"`
	Kind  string `json:"kind"` // changed, added, removed
}

func Diff(left, right Pack) PackDiff {
	out := PackDiff{LeftProofID: left.ProofID, RightProofID: right.ProofID, Changes: []Change{}}
	type field struct {
		name  string
		left  any
		right any
	}
	fields := []field{
		{"source_traces", left.SourceTraces, right.SourceTraces},
		{"dataset", left.Dataset, right.Dataset},
		{"evaluations", left.Evaluations, right.Evaluations},
		{"evaluator_results", left.EvaluatorResults, right.EvaluatorResults},
		{"reviews", left.Reviews, right.Reviews},
		{"contract", left.Contract, right.Contract},
		{"outcomes", left.Outcomes, right.Outcomes},
		{"reconciliation", left.Reconciliation, right.Reconciliation},
		{"comparison", left.Comparison, right.Comparison},
		{"decision", left.Decision, right.Decision},
		{"completeness", left.Completeness, right.Completeness},
		{"missing_evidence", left.MissingEvidence, right.MissingEvidence},
		{"evidence_sha256", left.EvidenceSHA256, right.EvidenceSHA256},
	}
	for _, f := range fields {
		l, _ := json.Marshal(f.left)
		r, _ := json.Marshal(f.right)
		if bytes.Equal(l, r) {
			continue
		}
		kind := "changed"
		if len(bytes.TrimSpace(l)) == 0 || bytes.Equal(bytes.TrimSpace(l), []byte("null")) {
			kind = "added"
		} else if len(bytes.TrimSpace(r)) == 0 || bytes.Equal(bytes.TrimSpace(r), []byte("null")) {
			kind = "removed"
		}
		out.Changes = append(out.Changes, Change{Field: f.name, Kind: kind})
	}
	out.EvidenceChanged = left.EvidenceSHA256 != right.EvidenceSHA256
	missing := map[string]bool{}
	for _, value := range left.MissingEvidence {
		missing[value] = true
	}
	for _, value := range right.MissingEvidence {
		missing[value] = true
	}
	for value := range missing {
		out.MissingEvidence = append(out.MissingEvidence, value)
	}
	sort.Strings(out.MissingEvidence)
	return out
}
