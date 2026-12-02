package main

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/evals"
	"github.com/bindle-ai/bindle/backend/internal/proof"
)

func testPack(t *testing.T) proof.Pack {
	return buildTestPack(t, true)
}

func buildTestPack(t *testing.T, contractAvailable bool) proof.Pack {
	t.Helper()
	pack, err := proof.Build(proof.Inputs{
		Experiment: control.Experiment{
			ID: "ex_0123456789abcdef0123", DatasetID: "ds_0123456789abcdef0123", DatasetRevision: 4,
			BaselineVersion: "v1", CandidateVersion: "v2", Decision: "approved",
			Reason: "within tolerance", EvidenceSHA256: "comparison-hash",
			Baseline:  control.ExperimentMetrics{Version: "v1", Runs: 5, OutcomeRuns: 5, OutcomeSuccessRate: 0.8},
			Candidate: control.ExperimentMetrics{Version: "v2", Runs: 5, OutcomeRuns: 5, OutcomeSuccessRate: 0.9},
			Approval:  &control.ExperimentApproval{Decision: "approved", EvidenceSHA256: "comparison-hash", ApprovedBy: "user_1"},
		},
		Dataset:           control.Dataset{ID: "ds_0123456789abcdef0123", Revision: 4, Items: 2},
		Items:             []evals.Run{{TraceID: "trace-2"}, {TraceID: "trace-1"}},
		EvalRuns:          []control.EvalRun{{ID: "ev_0123456789abcdef0123", Items: 2}},
		ContractAvailable: contractAvailable,
	})
	if err != nil {
		t.Fatal(err)
	}
	return pack
}

func TestRunVerifiesFile(t *testing.T) {
	pack := testPack(t)
	data, err := json.Marshal(pack)
	if err != nil {
		t.Fatal(err)
	}
	path := t.TempDir() + "/proof.json"
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}

	var out bytes.Buffer
	if err := run([]string{"verify", path}, &out, &bytes.Buffer{}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "valid proof "+pack.ProofID) {
		t.Fatalf("output = %q", out.String())
	}
}

func TestRunVerifiesStdinAndRejectsTampering(t *testing.T) {
	pack := testPack(t)
	data, err := json.Marshal(pack)
	if err != nil {
		t.Fatal(err)
	}
	data = bytes.Replace(data, []byte(`"revision":4`), []byte(`"revision":5`), 1)

	var out bytes.Buffer
	if err := verifyInput(bytes.NewReader(data), &out); err == nil {
		t.Fatal("accepted a tampered proof pack")
	}
}

func TestRunGateApprovesCompletePack(t *testing.T) {
	pack := testPack(t)
	data, err := json.Marshal(pack)
	if err != nil {
		t.Fatal(err)
	}
	path := t.TempDir() + "/proof.json"
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}

	var out bytes.Buffer
	if err := run([]string{"gate", path}, &out, &bytes.Buffer{}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "release approved by proof "+pack.ProofID) {
		t.Fatalf("output = %q", out.String())
	}
}

func TestRunGateRejectsIncompletePack(t *testing.T) {
	pack := buildTestPack(t, false)
	data, err := json.Marshal(pack)
	if err != nil {
		t.Fatal(err)
	}
	path := t.TempDir() + "/proof.json"
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}

	var out bytes.Buffer
	if err := run([]string{"gate", path}, &out, &bytes.Buffer{}); err == nil {
		t.Fatal("accepted an incomplete proof pack")
	}
}

func TestRunCreatesAndGatesAttestation(t *testing.T) {
	pack := testPack(t)
	dir := t.TempDir()
	proofPath := dir + "/proof.json"
	attestationPath := dir + "/attestation.json"
	keyPath := dir + "/private.key"
	data, err := json.Marshal(pack)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(proofPath, data, 0o600); err != nil {
		t.Fatal(err)
	}
	_, privateKey, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(keyPath, []byte(base64.StdEncoding.EncodeToString(privateKey)), 0o600); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err := run([]string{
		"attest", "--private-key", keyPath, "--signer", "release-ci",
		"--out", attestationPath, proofPath,
	}, &out, &bytes.Buffer{}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(attestationPath); err != nil {
		t.Fatal(err)
	}
	if err := run([]string{"gate-attestation", attestationPath}, &out, &bytes.Buffer{}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "valid attestation") {
		t.Fatalf("output = %q", out.String())
	}
}

func TestRunGatePolicyModes(t *testing.T) {
	pack := testPack(t)
	dir := t.TempDir()
	path := dir + "/proof.json"
	data, err := json.Marshal(pack)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err := run([]string{"gate", "--require-evals", "--require-contract", "--require-outcomes", "--require-approval", path}, &out, &bytes.Buffer{}); err != nil {
		t.Fatal(err)
	}
	incomplete := buildTestPack(t, false)
	incompleteData, err := json.Marshal(incomplete)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, incompleteData, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := run([]string{"gate", "--require-contract", path}, &out, &bytes.Buffer{}); err == nil {
		t.Fatal("accepted a proof without required contract evidence")
	}
}

func TestRunGatePolicyProfile(t *testing.T) {
	pack := testPack(t)
	dir := t.TempDir()
	proofPath := dir + "/proof.json"
	policyPath := dir + "/release-policy.json"
	data, err := json.Marshal(pack)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(proofPath, data, 0o600); err != nil {
		t.Fatal(err)
	}
	policy := proof.PolicyProfile{
		Schema: proof.PolicySchemaV1,
		Name:   "production",
		Rules: proof.Policy{
			RequireEvaluations: true,
			RequireContract:    true,
			RequireOutcomes:    true,
			RequireApproval:    true,
		},
	}
	data, err = json.Marshal(policy)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(policyPath, data, 0o600); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err := run([]string{"gate", "--policy", policyPath, proofPath}, &out, &bytes.Buffer{}); err != nil {
		t.Fatalf("policy profile rejected a valid pack: %v", err)
	}

	incomplete := buildTestPack(t, false)
	data, err = json.Marshal(incomplete)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(proofPath, data, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := run([]string{"gate", "--policy", policyPath, proofPath}, &out, &bytes.Buffer{}); err == nil {
		t.Fatal("policy profile accepted incomplete evidence")
	}
}

func TestReadPolicyProfileRejectsUnknownFields(t *testing.T) {
	path := t.TempDir() + "/policy.json"
	if err := os.WriteFile(path, []byte(`{"schema":"bindle.proof-policy/v1","name":"production","rules":{},"unexpected":true}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := readPolicyProfile(path); err == nil {
		t.Fatal("accepted an unknown policy field")
	}
}

func TestReadPolicyProfileRejectsTrailingJSON(t *testing.T) {
	path := t.TempDir() + "/policy.json"
	data := `{"schema":"bindle.proof-policy/v1","name":"production","rules":{}} {}`
	if err := os.WriteFile(path, []byte(data), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := readPolicyProfile(path); err == nil {
		t.Fatal("accepted trailing JSON")
	}
}
