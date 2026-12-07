package api

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/proof"
)

type fakeReleasePolicies struct {
	policy     control.ReleasePolicy
	exceptions []control.ReleasePolicyException
}

func (f *fakeReleasePolicies) ListReleasePolicies(context.Context, string) ([]control.ReleasePolicy, error) {
	if f.policy.ID == "" {
		return []control.ReleasePolicy{}, nil
	}
	return []control.ReleasePolicy{f.policy}, nil
}

func (f *fakeReleasePolicies) CreateReleasePolicy(_ context.Context, _, _ string, p control.ReleasePolicy) (control.ReleasePolicy, error) {
	p.ID = "pol_" + strings.Repeat("a", 20)
	p.CreatedAt = time.Now().UTC()
	f.policy = p
	return p, nil
}

func (f *fakeReleasePolicies) GetReleasePolicy(context.Context, string, string) (control.ReleasePolicy, error) {
	if f.policy.ID == "" {
		return control.ReleasePolicy{}, control.ErrNotFound
	}
	return f.policy, nil
}

func (f *fakeReleasePolicies) ListReleasePolicyExceptions(context.Context, string, string) ([]control.ReleasePolicyException, error) {
	if f.exceptions == nil {
		return []control.ReleasePolicyException{}, nil
	}
	return f.exceptions, nil
}

func (f *fakeReleasePolicies) AddReleasePolicyException(_ context.Context, _, userID, policyID, scope, reason string, expiresAt time.Time) (control.ReleasePolicyException, error) {
	if f.policy.ID == "" || policyID != f.policy.ID {
		return control.ReleasePolicyException{}, control.ErrNotFound
	}
	exception := control.ReleasePolicyException{
		ID: "pex_" + strings.Repeat("b", 20), PolicyID: policyID, Scope: scope, Reason: reason,
		ExpiresAt: expiresAt, ApprovedBy: userID, CreatedBy: userID, CreatedAt: time.Now().UTC(),
	}
	f.exceptions = append(f.exceptions, exception)
	return exception, nil
}

type fakePolicyProofs struct {
	record control.ProofRecord
}

func (f *fakePolicyProofs) PutProof(context.Context, string, string, string, json.RawMessage) (control.ProofRecord, error) {
	return f.record, nil
}

func (f *fakePolicyProofs) GetProof(context.Context, string, string) (control.ProofRecord, error) {
	if f.record.ID == "" {
		return control.ProofRecord{}, control.ErrNotFound
	}
	return f.record, nil
}

func TestReleasePolicyRegistryEndpoints(t *testing.T) {
	store := &fakeReleasePolicies{}
	srv := &Server{ReleasePolicies: store, Sessions: tokenResolver{"tok-a": "tenant-a", "member-a": "tenant-a"}, Log: slog.New(slog.NewTextHandler(io.Discard, nil))}
	h := srv.Handler()

	future := time.Now().UTC().Add(24 * time.Hour).Format(time.RFC3339)
	body := `{"name":"production","version":1,"schema":"bindle.proof-policy/v1","description":"Production release gate","owner":"platform","expires_at":"` + future + `","rules":{"require_evaluations":true,"require_contract":true}}`
	w, out := send(t, h, "POST", "/api/release-policies", "tok-a", body)
	if w.Code != 201 {
		t.Fatalf("create status = %d, body = %#v", w.Code, out)
	}
	policy := out["policy"].(map[string]any)
	if policy["id"] != "pol_"+strings.Repeat("a", 20) || policy["version"] != float64(1) {
		t.Fatalf("policy = %#v", policy)
	}

	w, out = send(t, h, "GET", "/api/release-policies", "tok-a", "")
	if w.Code != 200 || len(out["policies"].([]any)) != 1 {
		t.Fatalf("list status = %d, body = %#v", w.Code, out)
	}
	w, out = send(t, h, "GET", "/api/release-policies/"+policy["id"].(string), "tok-a", "")
	if w.Code != 200 || len(out["exceptions"].([]any)) != 0 {
		t.Fatalf("get status = %d, body = %#v", w.Code, out)
	}
	w, out = send(t, h, "GET", "/api/release-policies/"+policy["id"].(string)+"/profile", "tok-a", "")
	if w.Code != 200 || out["schema"] != "bindle.proof-policy/v1" || out["name"] != "production" {
		t.Fatalf("profile status = %d, body = %#v", w.Code, out)
	}
	if _, ok := out["policy"]; ok {
		t.Fatalf("profile unexpectedly contains registry envelope: %#v", out)
	}

	expires := time.Now().UTC().Add(12 * time.Hour).Format(time.RFC3339)
	w, out = send(t, h, "POST", "/api/release-policies/"+policy["id"].(string)+"/exceptions", "tok-a", `{"scope":"experiment:ex_123","reason":"rollback window","expires_at":"`+expires+`"}`)
	if w.Code != 201 {
		t.Fatalf("exception status = %d, body = %#v", w.Code, out)
	}
	exception := out["exception"].(map[string]any)
	if exception["approved_by"] != "usr_tok-a" {
		t.Fatalf("exception = %#v", exception)
	}

	proofID := "proof_" + strings.Repeat("c", 20)
	pack, err := json.Marshal(proof.Pack{
		Schema: proof.SchemaV1, ProofID: proofID,
		Comparison: proof.ComparisonEvidence{ExperimentID: "ex_123"},
		Contract:   proof.ContractEvidence{Status: "missing"},
	})
	if err != nil {
		t.Fatal(err)
	}
	srv.Proofs = &fakePolicyProofs{record: control.ProofRecord{ID: proofID, Pack: pack}}
	w, out = send(t, h, "POST", "/api/release-policies/"+policy["id"].(string)+"/evaluate", "tok-a", `{"proof_id":"`+proofID+`"}`)
	if w.Code != 200 || out["decision"] != "blocked" || out["gate_passed"] != false || len(out["available_exceptions"].([]any)) != 1 {
		t.Fatalf("blocked evaluation status = %d, body = %#v", w.Code, out)
	}
	w, out = send(t, h, "POST", "/api/release-policies/"+policy["id"].(string)+"/evaluate", "tok-a", `{"proof_id":"`+proofID+`","exception_id":"`+exception["id"].(string)+`"}`)
	if w.Code != 200 || out["decision"] != "exceptioned" || out["gate_passed"] != true {
		t.Fatalf("exceptioned evaluation status = %d, body = %#v", w.Code, out)
	}

	store.policy.ExpiresAt = func() *time.Time {
		expired := time.Now().UTC().Add(-time.Hour)
		return &expired
	}()
	w, _ = send(t, h, "GET", "/api/release-policies/"+policy["id"].(string)+"/profile", "tok-a", "")
	if w.Code != 409 {
		t.Fatalf("expired profile status = %d", w.Code)
	}
	w, _ = send(t, h, "POST", "/api/release-policies/"+policy["id"].(string)+"/evaluate", "tok-a", `{"proof_id":"`+proofID+"\"}")
	if w.Code != 409 {
		t.Fatalf("expired policy status = %d", w.Code)
	}

	w, _ = send(t, h, "POST", "/api/release-policies", "member-a", body)
	if w.Code != 403 {
		t.Fatalf("member create status = %d", w.Code)
	}
}

func TestReleasePolicyValidationAndExceptionScope(t *testing.T) {
	store := &fakeReleasePolicies{}
	srv := &Server{ReleasePolicies: store, Sessions: tokenResolver{"tok-a": "tenant-a"}, Log: slog.New(slog.NewTextHandler(io.Discard, nil))}
	h := srv.Handler()

	future := time.Now().UTC().Add(24 * time.Hour).Format(time.RFC3339)
	expired := time.Now().UTC().Add(-time.Hour).Format(time.RFC3339)
	base := func(schema, expires string) string {
		return `{"name":"production","version":1,"schema":"` + schema + `","owner":"platform","expires_at":"` + expires + `","rules":{"require_evaluations":true}}`
	}

	w, _ := send(t, h, "POST", "/api/release-policies", "tok-a", base("bindle.proof-policy/v2", future))
	if w.Code != 400 {
		t.Fatalf("unsupported schema status = %d", w.Code)
	}
	w, _ = send(t, h, "POST", "/api/release-policies", "tok-a", base("bindle.proof-policy/v1", expired))
	if w.Code != 400 {
		t.Fatalf("expired policy create status = %d", w.Code)
	}

	w, out := send(t, h, "POST", "/api/release-policies", "tok-a", base("bindle.proof-policy/v1", future))
	if w.Code != 201 {
		t.Fatalf("valid policy status = %d, body = %#v", w.Code, out)
	}
	policyID := out["policy"].(map[string]any)["id"].(string)
	later := time.Now().UTC().Add(48 * time.Hour).Format(time.RFC3339)
	w, _ = send(t, h, "POST", "/api/release-policies/"+policyID+"/exceptions", "tok-a", `{"scope":"run:unsupported","reason":"too long","expires_at":"`+later+`"}`)
	if w.Code != 400 {
		t.Fatalf("exception beyond policy expiry status = %d", w.Code)
	}
	w, _ = send(t, h, "POST", "/api/release-policies/"+policyID+"/exceptions", "tok-a", `{"scope":"run:unsupported","reason":"temporary","expires_at":"`+future+`"}`)
	if w.Code != 201 {
		t.Fatalf("exception create status = %d", w.Code)
	}
}
