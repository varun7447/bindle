// Package arena provides deterministic comparisons for ephemeral model
// replay results. It intentionally does not score answer quality.
package arena

import (
	"math"

	"github.com/bindle-ai/bindle/backend/internal/replay"
)

type Candidate struct {
	ID            string
	Label         string
	Result        *replay.Result
	Error         string
	CostUSD       float64
	CostKnown     bool
	OutputChanged bool
}

type Metric struct {
	ID              string  `json:"id"`
	Label           string  `json:"label,omitempty"`
	Status          string  `json:"status"`
	LatencyMs       float64 `json:"latency_ms,omitempty"`
	LatencyDeltaMs  float64 `json:"latency_delta_ms,omitempty"`
	CostUSD         float64 `json:"cost_usd"`
	CostKnown       bool    `json:"cost_known"`
	CostDeltaUSD    float64 `json:"cost_delta_usd,omitempty"`
	OutputChanged   bool    `json:"output_changed,omitempty"`
}

type Summary struct {
	Completed       int      `json:"completed"`
	Failed          int      `json:"failed"`
	LowestCostID    string   `json:"lowest_cost_id,omitempty"`
	LowestLatencyID string   `json:"lowest_latency_id,omitempty"`
	QualityVerdict  string   `json:"quality_verdict"`
	Metrics         []Metric `json:"metrics"`
}

// Summarize compares candidates against the captured step. A lowest-cost or
// lowest-latency result is reported only when it is a strict, unambiguous
// minimum. Ties and unknown prices produce no winner.
func Summarize(originalLatencyMs float64, originalCostUSD float64, originalCostKnown bool, candidates []Candidate) Summary {
	summary := Summary{
		QualityVerdict: "unknown_without_evaluator",
		Metrics:        make([]Metric, 0, len(candidates)),
	}
	var lowestCost *Candidate
	var lowestLatency *Candidate
	costTie, latencyTie := false, false

	for _, candidate := range candidates {
		metric := Metric{
			ID: candidate.ID, Label: candidate.Label, CostUSD: candidate.CostUSD,
			CostKnown: candidate.CostKnown, OutputChanged: candidate.OutputChanged,
		}
		if candidate.Result == nil {
			metric.Status = "failed"
			summary.Failed++
			summary.Metrics = append(summary.Metrics, metric)
			continue
		}
		metric.Status = "completed"
		metric.LatencyMs = candidate.Result.LatencyMs
		metric.LatencyDeltaMs = candidate.Result.LatencyMs - originalLatencyMs
		if candidate.CostKnown && originalCostKnown {
			metric.CostDeltaUSD = candidate.CostUSD - originalCostUSD
		}
		summary.Completed++

		if candidate.CostKnown && (lowestCost == nil || !lowestCost.CostKnown || candidate.CostUSD < lowestCost.CostUSD) {
			lowestCost = &candidate
			costTie = false
		} else if candidate.CostKnown && lowestCost != nil && lowestCost.CostKnown && candidate.CostUSD == lowestCost.CostUSD {
			costTie = true
		}
		if lowestLatency == nil || candidate.Result.LatencyMs < lowestLatency.Result.LatencyMs {
			lowestLatency = &candidate
			latencyTie = false
		} else if candidate.Result.LatencyMs == lowestLatency.Result.LatencyMs {
			latencyTie = true
		}
		summary.Metrics = append(summary.Metrics, metric)
	}
	if lowestCost != nil && lowestCost.CostKnown && !costTie && !math.IsNaN(lowestCost.CostUSD) {
		summary.LowestCostID = lowestCost.ID
	}
	if lowestLatency != nil && !latencyTie && !math.IsNaN(lowestLatency.Result.LatencyMs) {
		summary.LowestLatencyID = lowestLatency.ID
	}
	return summary
}
