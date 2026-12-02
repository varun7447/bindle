package api

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/evaluator"
)

type fakeEvaluatorResults struct {
	records map[string]control.EvaluatorResultRecord
}

func (f *fakeEvaluatorResults) PutEvaluatorResult(_ context.Context, tenant string, result evaluator.Result, digest string, envelope json.RawMessage) (control.EvaluatorResultRecord, error) {
	if f.records == nil {
		f.records = map[string]control.EvaluatorResultRecord{}
	}
	if existing, ok := f.records[result.ResultID]; ok {
		if existing.TenantID != tenant {
			return control.EvaluatorResultRecord{}, control.ErrNotFound
		}
		if existing.Digest != digest {
			return control.EvaluatorResultRecord{}, control.ErrImmutable
		}
		return existing, nil
	}
	record := control.EvaluatorResultRecord{
		ResultID: result.ResultID, TenantID: tenant, EvaluatorID: result.EvaluatorID,
		EvaluatorVersion: result.EvaluatorVer, DatasetID: result.DatasetID,
		DatasetRevision: result.DatasetRevision, DatasetItemID: result.DatasetItemID,
		TraceID: result.TraceID, Agent: result.Agent, Version: result.Version,
		Passed: result.Passed, Score: result.Score, EvidenceSHA256: result.EvidenceSHA256,
		Digest: digest, Envelope: append(json.RawMessage(nil), envelope...), CreatedAt: time.Now().UTC(),
	}
	f.records[result.ResultID] = record
	return record, nil
}

func (f *fakeEvaluatorResults) GetEvaluatorResult(_ context.Context, tenant, id string) (control.EvaluatorResultRecord, error) {
	record, ok := f.records[id]
	if !ok || record.TenantID != tenant {
		return control.EvaluatorResultRecord{}, control.ErrNotFound
	}
	return record, nil
}

func (f *fakeEvaluatorResults) ListEvaluatorResults(_ context.Context, tenant, datasetID string) ([]control.EvaluatorResultRecord, error) {
	out := []control.EvaluatorResultRecord{}
	for _, record := range f.records {
		if record.TenantID == tenant && record.DatasetID == datasetID {
			out = append(out, record)
		}
	}
	return out, nil
}

func TestEvaluatorResultEndpointsVerifyAndScopeResults(t *testing.T) {
	_, privateKey, err := evaluator.NewKey()
	if err != nil {
		t.Fatal(err)
	}
	result := evaluator.Result{
		Schema: evaluator.SchemaV1, ResultID: "evr_0123456789abcdef0123",
		EvaluatorID: "refund-quality", EvaluatorVer: "v1",
		Dimension: "correctness",
		TraceID:   "0123456789abcdef0123456789abcdef", Agent: "refund-agent",
		Version: "v2", Passed: true, Reason: "policy passed",
		EvaluatedAt:    time.Now().UTC(),
		EvidenceSHA256: strings.Repeat("a", 64),
	}
	signed, err := evaluator.Sign(result, privateKey)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := json.Marshal(signed)
	store := &fakeEvaluatorResults{}
	handler := (&Server{
		EvaluatorResults: store,
		Sessions:         tokenResolver{"tok-a": "tenant-a", "tok-b": "tenant-b"},
		Log:              slog.New(slog.NewTextHandler(io.Discard, nil)),
	}).Handler()

	req := httptest.NewRequest(http.MethodPost, "/api/evaluator-results", strings.NewReader(string(body)))
	req.Header.Set("Authorization", "Bearer tok-a")
	res := httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusCreated {
		t.Fatalf("POST status = %d, body = %s", res.Code, res.Body.String())
	}

	req = httptest.NewRequest(http.MethodGet, "/api/evaluator-results/"+signed.ResultID, nil)
	req.Header.Set("Authorization", "Bearer tok-b")
	res = httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusNotFound {
		t.Fatalf("cross-tenant GET status = %d, body = %s", res.Code, res.Body.String())
	}

	req = httptest.NewRequest(http.MethodPost, "/api/evaluator-results", strings.NewReader(string(body)+"{}"))
	req.Header.Set("Authorization", "Bearer tok-a")
	res = httptest.NewRecorder()
	handler.ServeHTTP(res, req)
	if res.Code != http.StatusBadRequest {
		t.Fatalf("trailing JSON status = %d, body = %s", res.Code, res.Body.String())
	}
}
