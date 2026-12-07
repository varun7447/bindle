package arena

import (
	"testing"

	"github.com/bindle-ai/bindle/backend/internal/replay"
)

func TestSummarizeReportsStrictOperationalLeadersOnly(t *testing.T) {
	got := Summarize(100, 0.01, true, []Candidate{
		{ID: "fast", Result: &replay.Result{LatencyMs: 40}, CostUSD: 0.02, CostKnown: true},
		{ID: "slow", Result: &replay.Result{LatencyMs: 80}, CostUSD: 0.01, CostKnown: true, OutputChanged: true},
		{ID: "failed", Error: "provider unavailable"},
	})
	if got.Completed != 2 || got.Failed != 1 {
		t.Fatalf("counts = %d/%d, want 2/1", got.Completed, got.Failed)
	}
	if got.LowestCostID != "slow" || got.LowestLatencyID != "fast" {
		t.Fatalf("leaders = %q/%q", got.LowestCostID, got.LowestLatencyID)
	}
	if got.QualityVerdict != "unknown_without_evaluator" {
		t.Fatalf("quality verdict = %q", got.QualityVerdict)
	}
	if got.Metrics[0].LatencyDeltaMs != -60 || got.Metrics[1].CostDeltaUSD != 0 {
		t.Fatalf("unexpected deltas: %+v", got.Metrics)
	}
}

func TestSummarizeDoesNotChooseUnknownOrTiedCosts(t *testing.T) {
	got := Summarize(100, 0, false, []Candidate{
		{ID: "a", Result: &replay.Result{LatencyMs: 50}, CostUSD: 0.01, CostKnown: true},
		{ID: "b", Result: &replay.Result{LatencyMs: 50}, CostUSD: 0.01, CostKnown: true},
	})
	if got.LowestCostID != "" || got.LowestLatencyID != "" {
		t.Fatalf("expected no leaders for ties/unknown baseline: %+v", got)
	}
}
