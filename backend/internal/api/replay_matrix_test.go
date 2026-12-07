package api

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"testing"

	"github.com/bindle-ai/bindle/backend/internal/cost"
	"github.com/bindle-ai/bindle/backend/internal/query"
	"github.com/bindle-ai/bindle/backend/internal/ratelimit"
	"github.com/bindle-ai/bindle/backend/internal/replay"
)

type matrixAPIProvider struct{}

func (matrixAPIProvider) Run(_ context.Context, model, _ string, _ string, _ []replay.Message, _ int, _ *float64) (replay.Result, error) {
	return replay.Result{Model: model, Output: model + " answer", InputTokens: 2, OutputTokens: 1}, nil
}

func TestReplayMatrixIsBoundedAndDoesNotPersistKeys(t *testing.T) {
	stepID := strings.Repeat("1", 16)
	traceID := strings.Repeat("a", 32)
	srv := &Server{
		Store: &fakeStore{step: &query.StepDetail{
			StepSummary: query.StepSummary{StepID: stepID, Type: "llm_call", Model: "gpt-original"},
			Output:      "gpt-original answer",
		}, trace: &query.Trace{Steps: []query.StepSummary{
			{StepID: strings.Repeat("2", 16), Type: "tool_call", ToolName: "lookup_order", Status: "success"},
			{StepID: stepID, Type: "llm_call"},
		}}},
		Replay:        &replay.Runner{Providers: map[string]replay.Provider{"openai": matrixAPIProvider{}}},
		Prices:        cost.New(map[string]cost.Price{"gpt-one": {InputPerMTok: 1, OutputPerMTok: 1}}),
		ReplayLimiter: ratelimit.New(100, 4),
		Sessions:      tokenResolver{"tok-a": "tenant-a"},
		Log:           slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
	body := `{"variants":[
		{"id":"one","label":"Candidate one","provider":"openai","model":"gpt-one","api_key":"secret-one-123","messages":[{"role":"user","content":"hello"}]},
		{"id":"two","label":"Candidate two","provider":"openai","model":"gpt-two","api_key":"secret-two-456","messages":[{"role":"user","content":"hello"}]}
	]}`
	w, out := send(t, srv.Handler(), http.MethodPost, "/api/traces/"+traceID+"/steps/"+stepID+"/replay-matrix", "tok-a", body)
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, body = %#v", w.Code, out)
	}
	results := out["results"].([]any)
	if len(results) != 2 {
		t.Fatalf("results = %#v", results)
	}
	first := results[0].(map[string]any)
	if first["id"] != "one" || first["output_changed"] != true || first["cost_known"] != true {
		t.Fatalf("first result = %#v", first)
	}
	if strings.Contains(w.Body.String(), "secret-one") || strings.Contains(w.Body.String(), "secret-two") {
		t.Fatalf("matrix response leaked a key: %s", w.Body.String())
	}
	if out["policy_impact"] != "unknown" {
		t.Fatalf("policy impact = %#v", out["policy_impact"])
	}
	summary := out["behavioral_summary"].(map[string]any)
	if summary["changed_variants"] != float64(2) || summary["distinct_outputs"] != float64(2) {
		t.Fatalf("behavioral summary = %#v", summary)
	}
	arena := out["arena_summary"].(map[string]any)
	if arena["completed"] != float64(2) || arena["failed"] != float64(0) {
		t.Fatalf("arena summary = %#v", arena)
	}
	if arena["lowest_latency_id"] != nil &&
		arena["lowest_latency_id"] != "one" &&
		arena["lowest_latency_id"] != "two" {
		t.Fatalf("arena latency leader = %#v", arena["lowest_latency_id"])
	}

	w, out = send(t, srv.Handler(), http.MethodPost, "/api/traces/"+traceID+"/steps/"+stepID+"/replay-matrix", "tok-a", `{"use_recorded_tools":true,"variants":[
		{"id":"one","label":"Candidate one","provider":"openai","model":"gpt-one","api_key":"secret-one-123","messages":[{"role":"user","content":"hello"}]},
		{"id":"two","label":"Candidate two","provider":"openai","model":"gpt-two","api_key":"secret-two-456","messages":[{"role":"user","content":"hello"}]}
	]}`)
	if w.Code != http.StatusOK {
		t.Fatalf("cassette matrix status = %d, body = %#v", w.Code, out)
	}
	if out["tool_coverage"] != "complete" || out["tool_calls_used"] != float64(1) {
		t.Fatalf("tool context = %#v", out)
	}

	w, _ = send(t, srv.Handler(), http.MethodPost, "/api/traces/"+traceID+"/steps/"+stepID+"/replay-matrix", "tok-a", `{"variants":[{"id":"one","provider":"openai","model":"gpt-one","api_key":"secret-one-123","messages":[{"role":"user","content":"hello"}]}]}`)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("single variant status = %d", w.Code)
	}
}
