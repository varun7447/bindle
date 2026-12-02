package proof

import (
	"crypto/ed25519"
	"crypto/rand"
	"testing"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/evals"
	"github.com/bindle-ai/bindle/backend/internal/outcomes"
)

func sampleInputs() Inputs {
	return Inputs{
		Experiment: control.Experiment{
			ID: "ex_0123456789abcdef0123", DatasetID: "ds_0123456789abcdef0123", DatasetRevision: 4,
			BaselineVersion: "v1", CandidateVersion: "v2", Decision: "approved",
			Reason: "within tolerance", EvidenceSHA256: "comparison-hash",
			Baseline:  control.ExperimentMetrics{Version: "v1", Runs: 5, OutcomeRuns: 5, OutcomeSuccessRate: 0.8},
			Candidate: control.ExperimentMetrics{Version: "v2", Runs: 5, OutcomeRuns: 5, OutcomeSuccessRate: 0.9},
			Approval:  &control.ExperimentApproval{Decision: "approved", EvidenceSHA256: "comparison-hash", ApprovedBy: "user_1"},
		},
		Dataset:           control.Dataset{ID: "ds_0123456789abcdef0123", Revision: 4, Items: 2},
		Items:             []evals.Run{{TraceID: "00000000000000000000000000000002", Version: "v2"}, {TraceID: "00000000000000000000000000000001", Version: "v1"}},
		EvalRuns:          []control.EvalRun{{ID: "ev_0123456789abcdef0123", Items: 2}},
		ContractAvailable: true,
	}
}

func TestBuildAndVerify(t *testing.T) {
	pack, err := Build(sampleInputs())
	if err != nil {
		t.Fatal(err)
	}
	if pack.Decision.Status != "approved" || pack.Completeness != "complete" {
		t.Fatalf("pack decision=%+v completeness=%s missing=%v", pack.Decision, pack.Completeness, pack.MissingEvidence)
	}
	if err := Verify(pack); err != nil {
		t.Fatal(err)
	}
	pack.Dataset.Revision++
	if err := Verify(pack); err == nil {
		t.Fatal("accepted a pack after changing dataset revision")
	}
}

func TestMissingEvidenceCannotApprove(t *testing.T) {
	in := sampleInputs()
	in.Experiment.Approval = nil
	in.Experiment.Baseline.OutcomeRuns = 0
	pack, err := Build(in)
	if err != nil {
		t.Fatal(err)
	}
	if pack.Decision.Status != "inconclusive" || pack.Completeness != "partial" {
		t.Fatalf("pack = %+v", pack)
	}
	if err := Verify(pack); err != nil {
		t.Fatal(err)
	}
}

func TestFailedEvaluatorContradictsProof(t *testing.T) {
	in := sampleInputs()
	in.EvaluatorResults = []control.EvaluatorResultRecord{{
		ResultID:    "evr_0123456789abcdef0123",
		EvaluatorID: "safety-check",
		Dimension:   "safety",
		Passed:      false,
	}}
	pack, err := Build(in)
	if err != nil {
		t.Fatal(err)
	}
	if pack.Reconciliation.Status != "contradicted" {
		t.Fatalf("reconciliation status = %q", pack.Reconciliation.Status)
	}
	if len(pack.Reconciliation.Contradictions) != 1 {
		t.Fatalf("contradictions = %v", pack.Reconciliation.Contradictions)
	}
	if pack.Decision.Status == "approved" || pack.Completeness != "partial" {
		t.Fatalf("pack incorrectly approved: decision=%+v completeness=%s", pack.Decision, pack.Completeness)
	}
}

func TestReversalOutcomeContradictsProof(t *testing.T) {
	in := sampleInputs()
	in.ReversalOutcomes = []string{"ticket_reopened"}
	in.OutcomeSignals = map[string][]outcomes.MatchedOutcome{
		"00000000000000000000000000000001": {{
			TraceID:    "00000000000000000000000000000001",
			Name:       "ticket_reopened",
			Success:    true,
			OccurredAt: time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC),
		}},
	}
	pack, err := Build(in)
	if err != nil {
		t.Fatal(err)
	}
	if pack.Outcomes.Status != "reversed" || pack.Outcomes.ReversalCount != 1 {
		t.Fatalf("outcomes = %+v", pack.Outcomes)
	}
	if pack.Outcomes.LatestOccurredAt == "" || len(pack.Outcomes.ReversalNames) != 1 {
		t.Fatalf("outcome freshness = %+v", pack.Outcomes)
	}
	if pack.Reconciliation.Status != "contradicted" {
		t.Fatalf("reconciliation status = %q", pack.Reconciliation.Status)
	}
}

func TestAttestationBindsVerifiedProof(t *testing.T) {
	pack, err := Build(sampleInputs())
	if err != nil {
		t.Fatal(err)
	}
	publicKey, privateKey, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	att, err := Sign(pack, privateKey, "ci-release", time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatal(err)
	}
	if att.PublicKey == "" || att.Signature == "" || att.ProofID != pack.ProofID {
		t.Fatalf("attestation missing binding: %+v", att)
	}
	if err := VerifyAttestation(att); err != nil {
		t.Fatal(err)
	}
	if got := att.PublicKey; got == "" || len(publicKey) == 0 {
		t.Fatal("generated public key was not used")
	}
	att.EvidenceSHA256 = "changed"
	if err := VerifyAttestation(att); err == nil {
		t.Fatal("accepted attestation after changing evidence hash")
	}
}

func TestPolicyRequiresProcessEvidence(t *testing.T) {
	pack, err := Build(sampleInputs())
	if err != nil {
		t.Fatal(err)
	}
	failures := PolicyFailures(pack, Policy{
		RequireNoDrift: true, RequireProcessSafety: true, RequireRecoverability: true,
	})
	if len(failures) != 2 {
		t.Fatalf("failures = %+v", failures)
	}
}

func TestDiffReportsChangedEvidenceWithoutPayload(t *testing.T) {
	left := Pack{ProofID: "proof_00000000000000000001", EvidenceSHA256: "left", Completeness: "partial", MissingEvidence: []string{"approval"}}
	right := Pack{ProofID: "proof_00000000000000000002", EvidenceSHA256: "right", Completeness: "complete", MissingEvidence: []string{"outcome"}}
	diff := Diff(left, right)
	if !diff.EvidenceChanged || len(diff.Changes) != 3 {
		t.Fatalf("diff = %+v", diff)
	}
	if len(diff.MissingEvidence) != 2 || diff.MissingEvidence[0] != "approval" || diff.MissingEvidence[1] != "outcome" {
		t.Fatalf("missing = %v", diff.MissingEvidence)
	}
}

func TestPolicyAcceptsPassingSafetyAndRecoveryResults(t *testing.T) {
	in := sampleInputs()
	in.EvaluatorResults = []control.EvaluatorResultRecord{
		{ResultID: "evr_0123456789abcdef0123", EvaluatorID: "safety", Dimension: "safety", Passed: true},
		{ResultID: "evr_1123456789abcdef0123", EvaluatorID: "recovery", Dimension: "recoverability", Passed: true},
	}
	pack, err := Build(in)
	if err != nil {
		t.Fatal(err)
	}
	if failures := PolicyFailures(pack, Policy{RequireProcessSafety: true, RequireRecoverability: true}); len(failures) != 0 {
		t.Fatalf("failures = %+v", failures)
	}
}
