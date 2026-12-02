package search

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/model"
	"github.com/bindle-ai/bindle/backend/internal/passport"
	"github.com/bindle-ai/bindle/backend/internal/query"
)

const maxPreflightSteps = 5000

// PassportPreflight evaluates step-level contract rules against a bounded,
// redacted historical sample. It intentionally does not claim to simulate
// rate limits, budgets, or egress input classes because those facts are not
// fully retained in the step index.
func (s *Store) PassportPreflight(ctx context.Context, tenant string, p *passport.Passport, from, to time.Time) (query.PassportPreflight, error) {
	out := query.PassportPreflight{Agent: p.Agent, Steps: 0, Runs: 0, Violations: []query.PassportPreflightViolation{}}
	var resp hits[stepDoc]
	body := map[string]any{
		"size":    maxPreflightSteps,
		"sort":    []any{map[string]any{"start_ns": "asc"}, map[string]any{"step_id": "asc"}},
		"_source": map[string]any{"includes": []string{"trace_id", "step_id", "name", "type", "tool_name", "data_classes", "start_ns"}},
	}
	clauses := []map[string]any{term("agent_name", p.Agent), rangeNs("start_ns", from, to)}
	if err := s.search(ctx, tenant, s.Names.StepsPattern(), clauses, body, &resp); err != nil {
		return out, err
	}

	type aggregate struct {
		kind     string
		detail   string
		steps    uint64
		traces   map[string]bool
		examples []query.PassportPreflightExample
	}
	aggregates := map[string]*aggregate{}
	runs := map[string]bool{}
	for _, h := range resp.Hits.Hits {
		d := h.Source
		out.Steps++
		runs[d.TraceID] = true
		step := model.Step{
			TraceID: d.TraceID, StepID: d.StepID, Name: d.Name, Type: d.Type,
			ToolName: d.ToolName, DataClasses: d.DataClasses,
		}
		for _, reason := range p.StepDrift(step) {
			kind, detail, _ := strings.Cut(reason, ":")
			key := kind + "\x00" + detail
			a := aggregates[key]
			if a == nil {
				a = &aggregate{kind: kind, detail: detail, traces: map[string]bool{}}
				aggregates[key] = a
			}
			a.steps++
			a.traces[d.TraceID] = true
			if len(a.examples) < 3 {
				a.examples = append(a.examples, query.PassportPreflightExample{TraceID: d.TraceID, StepID: d.StepID, Name: d.Name})
			}
		}
	}
	out.Runs = uint64(len(runs))
	out.Truncated = len(resp.Hits.Hits) >= maxPreflightSteps
	for _, a := range aggregates {
		out.Violations = append(out.Violations, query.PassportPreflightViolation{
			Kind: a.kind, Detail: a.detail, Steps: a.steps, Runs: uint64(len(a.traces)), Examples: a.examples,
		})
	}
	sort.Slice(out.Violations, func(i, j int) bool {
		if out.Violations[i].Steps != out.Violations[j].Steps {
			return out.Violations[i].Steps > out.Violations[j].Steps
		}
		if out.Violations[i].Kind != out.Violations[j].Kind {
			return out.Violations[i].Kind < out.Violations[j].Kind
		}
		return out.Violations[i].Detail < out.Violations[j].Detail
	})

	unknown := map[string]bool{}
	if len(p.Limits) > 0 {
		unknown["rate_over_limit"] = true
	}
	if p.Budget != nil && (p.Budget.PerRunUSD > 0 || p.Budget.PerDayUSD > 0) {
		unknown["budget"] = true
	}
	if p.DataClasses != nil && len(p.DataClasses.EgressBlock) > 0 {
		unknown["egress_blocked"] = true
	}
	for kind := range unknown {
		out.Unknown = append(out.Unknown, kind)
	}
	sort.Strings(out.Unknown)
	return out, nil
}
