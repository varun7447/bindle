package api

import (
	"testing"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/evals"
)

func TestBuildEvidenceMapConnectsWorkflowArtifacts(t *testing.T) {
	now := time.Now().UTC()
	dataset := control.Dataset{
		ID:               "ds_00000000000000000001",
		Name:             "refund failures",
		SourceIncidentID: "in_00000000000000000001",
		SourceLabel:      "runaway loop",
		Revision:         2,
		Items:            1,
	}
	items := []evals.Run{{TraceID: "0123456789abcdef0123456789abcdef", Agent: "refund-agent", Version: "v2"}}
	evalRuns := []control.EvalRun{{ID: "ev_00000000000000000001", DatasetID: dataset.ID, Items: 1, CreatedAt: now}}
	experiments := []control.Experiment{{
		ID:               "ex_00000000000000000001",
		DatasetID:        dataset.ID,
		DatasetRevision:  2,
		BaselineVersion:  "v1",
		CandidateVersion: "v2",
		Decision:         "approved",
		Approval:         &control.ExperimentApproval{Decision: "approved", CreatedAt: now},
	}}
	reviews := []control.ReviewCase{{
		ID:      "rc_00000000000000000001",
		TraceID: items[0].TraceID,
		Source:  "failed run",
		Status:  "accepted",
	}}

	got := buildEvidenceMap(dataset, items, evalRuns, nil, experiments, reviews)
	if got.CurrentStep != "proof" {
		t.Fatalf("current step = %q, want proof", got.CurrentStep)
	}
	if len(got.Nodes) != 8 {
		t.Fatalf("nodes = %d, want 8", len(got.Nodes))
	}
	if len(got.Edges) != 8 {
		t.Fatalf("edges = %d, want 8", len(got.Edges))
	}
	if got.Nodes[0].Kind != "incident" || got.Nodes[1].Kind != "dataset" {
		t.Fatalf("unexpected node order: %#v", got.Nodes[:2])
	}
	if got.Nodes[len(got.Nodes)-1].Kind != "proof" {
		t.Fatalf("last node kind = %q, want proof", got.Nodes[len(got.Nodes)-1].Kind)
	}
	if got.Proof == nil || got.Proof.Completeness != "partial" || got.Proof.ContractStatus != "missing" {
		t.Fatalf("proof summary = %#v", got.Proof)
	}
	if len(got.Proof.MissingEvidenceLinks) == 0 || got.Proof.MissingEvidenceLinks[0].Href == "" {
		t.Fatalf("missing evidence links = %#v", got.Proof.MissingEvidenceLinks)
	}
}

func TestEvidenceMapFilters(t *testing.T) {
	items := []evals.Run{
		{TraceID: "trace-a", Agent: "refund-agent", Version: "v1"},
		{TraceID: "trace-b", Agent: "refund-agent", Version: "v2"},
		{TraceID: "trace-c", Agent: "support-agent", Version: "v2"},
	}
	got := filterEvidenceRuns(items, "refund-agent", "v2")
	if len(got) != 1 || got[0].TraceID != "trace-b" {
		t.Fatalf("filtered runs = %#v", got)
	}

	experiments := []control.Experiment{
		{ID: "ex_00000000000000000001", DatasetRevision: 1},
		{ID: "ex_00000000000000000002", DatasetRevision: 2},
	}
	gotExperiments := filterEvidenceExperiments(experiments, "", 2)
	if len(gotExperiments) != 1 || gotExperiments[0].ID != experiments[1].ID {
		t.Fatalf("filtered experiments = %#v", gotExperiments)
	}
}

func TestEvidenceMapShowsEvaluatorContradiction(t *testing.T) {
	now := time.Now().UTC()
	dataset := control.Dataset{
		ID:       "ds_00000000000000000001",
		Name:     "refund failures",
		Revision: 2,
		Items:    1,
	}
	items := []evals.Run{{TraceID: "0123456789abcdef0123456789abcdef", Agent: "refund-agent", Version: "v2"}}
	evaluatorResults := []control.EvaluatorResultRecord{{
		ResultID:    "evr_00000000000000000001",
		EvaluatorID: "safety-check",
		Dimension:   "safety",
		TraceID:     items[0].TraceID,
		Passed:      false,
	}}
	experiments := []control.Experiment{{
		ID:               "ex_00000000000000000001",
		DatasetID:        dataset.ID,
		DatasetRevision:  2,
		BaselineVersion:  "v1",
		CandidateVersion: "v2",
		Decision:         "approved",
		Approval:         &control.ExperimentApproval{Decision: "approved", CreatedAt: now},
	}}

	got := buildEvidenceMap(dataset, items, nil, evaluatorResults, experiments, nil)
	if got.Proof == nil {
		t.Fatal("proof summary is nil")
	}
	if got.Proof.ReconciliationStatus != "contradicted" {
		t.Fatalf("reconciliation status = %q", got.Proof.ReconciliationStatus)
	}
	if len(got.Proof.Contradictions) != 1 {
		t.Fatalf("contradictions = %#v", got.Proof.Contradictions)
	}
	found := false
	for _, link := range got.Proof.MissingEvidenceLinks {
		if link.Key == "evaluator contradiction review" && link.Href != "" {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("missing evaluator review link: %#v", got.Proof.MissingEvidenceLinks)
	}
}
