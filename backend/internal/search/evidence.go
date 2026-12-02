package search

import (
	"context"

	"github.com/bindle-ai/bindle/backend/internal/query"
)

// TraceEvidence returns exact-trace score, outcome and contract-drift facts.
// Payloads are never returned; this is only the small evidence summary needed
// by the release gate.
func (s *Store) TraceEvidence(ctx context.Context, tenant string, traceIDs []string) (map[string]query.TraceEvidence, error) {
	out := map[string]query.TraceEvidence{}
	if len(traceIDs) == 0 {
		return out, nil
	}
	if len(traceIDs) > 500 {
		traceIDs = traceIDs[:500]
	}
	for _, id := range traceIDs {
		out[id] = query.TraceEvidence{}
	}

	var resp struct {
		Aggregations struct {
			Traces struct {
				Buckets []struct {
					Key    string `json:"key"`
					Scores struct {
						Names struct {
							Buckets []struct {
								Key    string   `json:"key"`
								Count  uint64   `json:"doc_count"`
								Pass   keyCount `json:"pass"`
								Sum    numValue `json:"sum"`
								Valued struct {
									Value float64 `json:"value"`
								} `json:"valued"`
							} `json:"buckets"`
						} `json:"names"`
					} `json:"scores"`
					Outcomes struct {
						Names struct {
							Buckets []struct {
								Key  string   `json:"key"`
								Pass keyCount `json:"pass"`
							} `json:"buckets"`
						} `json:"names"`
					} `json:"outcomes"`
					Drift struct {
						DocCount uint64 `json:"doc_count"`
					} `json:"drift"`
				} `json:"buckets"`
			} `json:"traces"`
		} `json:"aggregations"`
	}
	ids := map[string]any{"terms": map[string]any{"trace_id": traceIDs}}
	body := map[string]any{"size": 0, "aggs": map[string]any{
		"traces": map[string]any{
			"terms": map[string]any{"field": "trace_id", "size": len(traceIDs)},
			"aggs": map[string]any{
				"scores": map[string]any{
					"filter": map[string]any{"bool": map[string]any{
						"must":     []any{term("type", "eval"), map[string]any{"exists": map[string]any{"field": "score_name"}}},
						"must_not": []any{term("score_source", "user"), term("score_source", "outcome")},
					}},
					"aggs": map[string]any{"names": map[string]any{
						"terms": map[string]any{"field": "score_name", "size": 50},
						"aggs": map[string]any{
							"pass":   map[string]any{"terms": map[string]any{"field": "score_pass", "size": 2}},
							"sum":    map[string]any{"sum": map[string]any{"field": "score_value"}},
							"valued": map[string]any{"value_count": map[string]any{"field": "score_value"}},
						},
					}},
				},
				"outcomes": map[string]any{
					"filter": term("score_source", "outcome"),
					"aggs": map[string]any{"names": map[string]any{
						"terms": map[string]any{"field": "score_name", "size": 50},
						"aggs":  map[string]any{"pass": map[string]any{"terms": map[string]any{"field": "score_pass", "size": 2}}},
					}},
				},
				"drift": map[string]any{"filter": map[string]any{"exists": map[string]any{"field": "passport_drift"}}},
			},
		},
	}}
	if err := s.search(ctx, tenant, s.Names.StepsPattern(), []map[string]any{ids}, body, &resp); err != nil {
		return nil, err
	}
	for _, bucket := range resp.Aggregations.Traces.Buckets {
		e := out[bucket.Key]
		for _, name := range bucket.Scores.Names.Buckets {
			score := query.TraceScore{
				Name: name.Key, Count: name.Count, Passed: name.Pass.count("pass"),
				Failed: name.Pass.count("fail"), Valued: uint64(name.Valued.Value),
			}
			if score.Valued > 0 {
				score.Average = name.Sum.get() / float64(score.Valued)
			}
			e.Scores = append(e.Scores, score)
		}
		for _, name := range bucket.Outcomes.Names.Buckets {
			e.Outcomes = append(e.Outcomes, query.TraceOutcome{
				Name: name.Key, Passed: name.Pass.count("pass"), Failed: name.Pass.count("fail"),
			})
		}
		e.ContractDrift = bucket.Drift.DocCount > 0
		out[bucket.Key] = e
	}
	return out, nil
}
