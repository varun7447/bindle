package alerts

import (
	"context"
	"testing"
	"time"
)

type proofSourceStub struct {
	proofs []ProofSignal
}

func (p proofSourceStub) RecentProofs(context.Context, string, time.Time, time.Time) ([]ProofSignal, error) {
	return p.proofs, nil
}

func TestProofAlerts(t *testing.T) {
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	e := &Evaluator{
		Proofs: proofSourceStub{proofs: []ProofSignal{
			{ID: "proof_1", Completeness: "partial", Reconciliation: "pending"},
			{ID: "proof_2", Completeness: "complete", Reconciliation: "contradicted"},
			{ID: "proof_3", Completeness: "partial", Reconciliation: "contradicted"},
		}},
		Now: func() time.Time { return now },
	}
	for _, tc := range []struct {
		name     string
		kind     string
		wantText string
	}{
		{name: "incomplete", kind: KindProofIncomplete, wantText: "2 incomplete Proof Packs"},
		{name: "contradiction", kind: KindProofContradiction, wantText: "2 contradicted Proof Packs"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := e.detect(context.Background(), "tenant-a", Rule{ID: "rule-" + tc.name, Kind: tc.kind, Threshold: 2, WindowMinutes: 60})
			if err != nil {
				t.Fatal(err)
			}
			if len(got) != 1 {
				t.Fatalf("events = %#v", got)
			}
			if got[0].Summary != tc.wantText+" created in the last 60 minutes (threshold 2)" {
				t.Fatalf("summary = %q", got[0].Summary)
			}
			if got[0].Details["matching"] != 2 {
				t.Fatalf("details = %#v", got[0].Details)
			}
			if got[0].Details["console_path"] != "/evidence-map" {
				t.Fatalf("console path = %#v", got[0].Details["console_path"])
			}
		})
	}
}

func TestProofAlertRequiresSource(t *testing.T) {
	e := &Evaluator{Now: func() time.Time { return time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC) }}
	if _, err := e.detect(context.Background(), "tenant-a", Rule{Kind: KindProofIncomplete, Threshold: 1, WindowMinutes: 60}); err == nil {
		t.Fatal("proof alert fired without a proof source")
	}
}
