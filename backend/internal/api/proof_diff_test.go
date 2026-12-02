package api

import (
	"context"
	"encoding/json"
	"sync"
	"testing"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/proof"
)

type fakeProofStore struct {
	mu      sync.Mutex
	tenant  []string
	records map[string]control.ProofRecord
}

func (f *fakeProofStore) PutProof(_ context.Context, tenant, id, evidenceSHA256 string, pack json.RawMessage) (control.ProofRecord, error) {
	return control.ProofRecord{ID: id, TenantID: tenant, EvidenceSHA256: evidenceSHA256, Pack: pack}, nil
}

func (f *fakeProofStore) GetProof(_ context.Context, tenant, id string) (control.ProofRecord, error) {
	f.mu.Lock()
	f.tenant = append(f.tenant, tenant)
	f.mu.Unlock()
	record, ok := f.records[id]
	if !ok || record.TenantID != tenant {
		return control.ProofRecord{}, control.ErrNotFound
	}
	return record, nil
}

func TestDiffStoredProofsIsTenantScopedAndMetadataOnly(t *testing.T) {
	leftID := "proof_00000000000000000001"
	rightID := "proof_00000000000000000002"
	left, err := json.Marshal(proof.Pack{
		ProofID:         leftID,
		Completeness:    "partial",
		MissingEvidence: []string{"approval"},
		EvidenceSHA256:  "left",
	})
	if err != nil {
		t.Fatal(err)
	}
	right, err := json.Marshal(proof.Pack{
		ProofID:         rightID,
		Completeness:    "complete",
		MissingEvidence: []string{"outcome"},
		EvidenceSHA256:  "right",
	})
	if err != nil {
		t.Fatal(err)
	}
	store := &fakeProofStore{records: map[string]control.ProofRecord{
		leftID:  {ID: leftID, TenantID: "tenant-a", Pack: left},
		rightID: {ID: rightID, TenantID: "tenant-a", Pack: right},
	}}
	s := &Server{
		Store:    &fakeStore{},
		Proofs:   store,
		Sessions: tokenResolver{"tok-a": "tenant-a", "tok-b": "tenant-b"},
	}
	h := s.Handler()

	w, body := get(t, h, "/api/proofs/diff?left="+leftID+"&right="+rightID, "tok-a")
	if w.Code != 200 {
		t.Fatalf("status = %d, body = %#v", w.Code, body)
	}
	if body["evidence_changed"] != true {
		t.Fatalf("body = %#v", body)
	}
	if _, ok := body["changes"]; !ok {
		t.Fatalf("diff omitted changes: %#v", body)
	}
	if len(store.tenant) != 2 || store.tenant[0] != "tenant-a" || store.tenant[1] != "tenant-a" {
		t.Fatalf("proof store tenants = %#v", store.tenant)
	}

	w, body = get(t, h, "/api/proofs/diff?left="+leftID+"&right="+rightID, "tok-b")
	if w.Code != 404 || errCode(body) != "not_found" {
		t.Fatalf("cross-tenant status = %d, body = %#v", w.Code, body)
	}

	w, body = get(t, h, "/api/proofs/diff?left=bad&right="+rightID, "tok-a")
	if w.Code != 400 || errCode(body) != "bad_request" {
		t.Fatalf("invalid ID status = %d, body = %#v", w.Code, body)
	}
}
