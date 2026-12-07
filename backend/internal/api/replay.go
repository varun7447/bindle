package api

import (
	"context"
	"crypto/sha256"
	"errors"
	"net/http"
	"strings"
	"sync"

	"github.com/bindle-ai/bindle/backend/internal/cassette"
	"github.com/bindle-ai/bindle/backend/internal/arena"
	"github.com/bindle-ai/bindle/backend/internal/ratelimit"
	"github.com/bindle-ai/bindle/backend/internal/replay"
	"github.com/bindle-ai/bindle/backend/internal/sdkconfig"
)

const (
	maxReplayBodyBytes       = 512 << 10
	maxReplayMatrixBodyBytes = 1 << 20
)

var (
	defaultReplayLimiter     *ratelimit.Limiter
	defaultReplayLimiterOnce sync.Once
)

func (s *Server) replayLimiter() *ratelimit.Limiter {
	if s.ReplayLimiter != nil {
		return s.ReplayLimiter
	}
	defaultReplayLimiterOnce.Do(func() { defaultReplayLimiter = ratelimit.New(10.0/60, 5) })
	return defaultReplayLimiter
}

// replayStep runs one captured LLM step again with the caller's edits and
// their own provider key. Nothing about the replay is stored: the key is
// used for this request only, and the result is returned, not saved.
func (s *Server) replayStep(w http.ResponseWriter, r *http.Request) {
	if s.Replay == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "replay is not configured")
		return
	}
	traceID, stepID := strings.ToLower(r.PathValue("id")), strings.ToLower(r.PathValue("step"))
	if !traceIDRe.MatchString(traceID) || !stepIDRe.MatchString(stepID) {
		badRequest(w, "invalid trace or step ID")
		return
	}
	tenant := tenantFrom(r.Context())
	if !s.replayLimiter().Allow(tenant, 1) {
		w.Header().Set("Retry-After", "30")
		writeError(w, http.StatusTooManyRequests, "rate_limited", "too many replays; try again in a minute")
		return
	}
	var b struct {
		Provider    string           `json:"provider"`
		Model       string           `json:"model"`
		APIKey      string           `json:"api_key"`
		Messages    []replay.Message `json:"messages"`
		MaxTokens   int              `json:"max_tokens"`
		Temperature *float64         `json:"temperature"`
	}
	if !decodeBodyLimit(w, r, &b, maxReplayBodyBytes) {
		return
	}
	req := replay.Request{Provider: b.Provider, Model: strings.TrimSpace(b.Model), APIKey: strings.TrimSpace(b.APIKey), Messages: b.Messages, MaxTokens: b.MaxTokens, Temperature: b.Temperature}
	b.APIKey = ""
	if err := replay.Validate(req); err != nil {
		badRequest(w, err.Error())
		return
	}
	orig, err := s.Store.GetStep(r.Context(), tenant, traceID, stepID)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	if orig == nil {
		writeError(w, http.StatusNotFound, "not_found", "step not found")
		return
	}
	if orig.Type != "llm_call" {
		badRequest(w, "only LLM steps can be replayed")
		return
	}
	res, err := s.Replay.Run(r.Context(), req)
	var pe *replay.ProviderError
	switch {
	case errors.Is(err, replay.ErrUnsupported):
		badRequest(w, "replay with "+req.Provider+" isn't available in this build")
		return
	case errors.As(err, &pe):
		writeError(w, http.StatusBadGateway, "provider_error", pe.Error())
		return
	case err != nil && (strings.HasPrefix(err.Error(), "the conversation") || strings.HasPrefix(err.Error(), "add at least")):
		badRequest(w, err.Error())
		return
	case err != nil:
		s.logger().Warn("replay failed", "tenant", tenant, "provider", req.Provider) // never the error text: it may quote the request
		writeError(w, http.StatusBadGateway, "provider_error", "the provider could not be reached")
		return
	}
	costUSD, known := s.replayCost(r, req.Provider, res)
	writeJSON(w, http.StatusOK, map[string]any{
		"result": res, "cost_usd": costUSD, "cost_known": known,
		"original": map[string]any{
			"model": orig.Model, "output": orig.Output, "input_tokens": orig.InputTokens, "output_tokens": orig.OutputTokens,
			"cached_tokens": orig.CachedTokens, "cost_usd": orig.CostUSD, "cost_known": orig.CostKnown, "duration_ms": orig.DurationMs,
		},
	})
}

// replayMatrix runs a bounded set of counterfactuals against the same
// captured LLM step. Each variant supplies its own model and one-request key.
// Nothing is stored, and a failed variant does not discard successful peers.
func (s *Server) replayMatrix(w http.ResponseWriter, r *http.Request) {
	if s.Replay == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "replay is not configured")
		return
	}
	traceID, stepID := strings.ToLower(r.PathValue("id")), strings.ToLower(r.PathValue("step"))
	if !traceIDRe.MatchString(traceID) || !stepIDRe.MatchString(stepID) {
		badRequest(w, "invalid trace or step ID")
		return
	}
	var body struct {
		UseRecordedTools bool `json:"use_recorded_tools"`
		Variants         []struct {
			ID          string           `json:"id"`
			Label       string           `json:"label"`
			Provider    string           `json:"provider"`
			Model       string           `json:"model"`
			APIKey      string           `json:"api_key"`
			Messages    []replay.Message `json:"messages"`
			MaxTokens   int              `json:"max_tokens"`
			Temperature *float64         `json:"temperature"`
		} `json:"variants"`
	}
	if !decodeBodyLimit(w, r, &body, maxReplayMatrixBodyBytes) {
		return
	}
	variants := make([]replay.MatrixVariant, 0, len(body.Variants))
	for _, variant := range body.Variants {
		variants = append(variants, replay.MatrixVariant{
			ID: variant.ID, Label: variant.Label, Provider: variant.Provider, Model: variant.Model,
			APIKey: variant.APIKey, Messages: variant.Messages, MaxTokens: variant.MaxTokens, Temperature: variant.Temperature,
		})
	}
	if err := replay.ValidateMatrix(variants); err != nil {
		badRequest(w, err.Error())
		return
	}
	tenant := tenantFrom(r.Context())
	if !s.replayLimiter().Allow(tenant, len(variants)) {
		w.Header().Set("Retry-After", "30")
		writeError(w, http.StatusTooManyRequests, "rate_limited", "too many replays; try again in a minute")
		return
	}
	orig, err := s.Store.GetStep(r.Context(), tenant, traceID, stepID)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	if orig == nil {
		writeError(w, http.StatusNotFound, "not_found", "step not found")
		return
	}
	if orig.Type != "llm_call" {
		badRequest(w, "only LLM steps can be replayed")
		return
	}
	toolCoverage := "not_requested"
	toolCallsUsed := 0
	var incomplete []string
	if body.UseRecordedTools {
		recorded, cassetteErr := cassette.BuildBeforeStep(r.Context(), s.Store, tenant, traceID, stepID, s.MaxSteps)
		if cassetteErr != nil {
			s.storeError(w, r, cassetteErr)
			return
		}
		if recorded == nil {
			writeError(w, http.StatusNotFound, "not_found", "recorded tool context is unavailable")
			return
		}
		toolCoverage = "complete"
		if len(recorded.Incomplete) > 0 {
			toolCoverage = "partial"
			incomplete = append(incomplete, recorded.Incomplete...)
		}
		toolCallsUsed = len(recorded.ToolCalls)
		toolMessages := make([]replay.Message, 0, len(recorded.ToolCalls))
		for _, call := range recorded.ToolCalls {
			text := "Recorded result"
			if call.Tool != "" {
				text += " from " + call.Tool
			}
			if call.Status != "" {
				text += " (" + call.Status + ")"
			}
			if call.Result != "" {
				text += ":\n" + call.Result
			}
			if call.Error != "" {
				text += "\nError: " + call.Error
			}
			toolMessages = append(toolMessages, replay.Message{Role: "tool", Content: text})
		}
		for i := range variants {
			variants[i].Messages = append(append([]replay.Message(nil), variants[i].Messages...), toolMessages...)
		}
	}
	results, err := s.Replay.RunMatrix(r.Context(), variants)
	if err != nil {
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			writeError(w, http.StatusGatewayTimeout, "provider_error", "the replay matrix timed out")
			return
		}
		s.logger().Warn("replay matrix failed", "tenant", tenant)
		writeError(w, http.StatusBadGateway, "provider_error", "the replay matrix could not be completed")
		return
	}
	type matrixResult struct {
		ID            string         `json:"id"`
		Label         string         `json:"label,omitempty"`
		Result        *replay.Result `json:"result,omitempty"`
		Error         string         `json:"error,omitempty"`
		CostUSD       float64        `json:"cost_usd"`
		CostKnown     bool           `json:"cost_known"`
		OutputChanged *bool          `json:"output_changed,omitempty"`
	}
	out := make([]matrixResult, 0, len(results))
	candidates := make([]arena.Candidate, 0, len(results))
	outputs := make(map[[32]byte]struct{}, len(results))
	changedVariants := 0
	for i, item := range results {
		row := matrixResult{ID: item.ID, Label: item.Label, Result: item.Result, Error: item.Error}
		if item.Result != nil {
			row.CostUSD, row.CostKnown = s.replayCost(r, variants[i].Provider, *item.Result)
			changed := item.Result.Output != orig.Output
			row.OutputChanged = &changed
			if changed {
				changedVariants++
			}
			outputs[sha256.Sum256([]byte(item.Result.Output))] = struct{}{}
		}
		candidates = append(candidates, arena.Candidate{
			ID: row.ID, Label: row.Label, Result: row.Result, Error: row.Error,
			CostUSD: row.CostUSD, CostKnown: row.CostKnown,
			OutputChanged: row.OutputChanged != nil && *row.OutputChanged,
		})
		out = append(out, row)
	}
	arenaSummary := arena.Summarize(orig.DurationMs, orig.CostUSD, orig.CostKnown, candidates)
	writeJSON(w, http.StatusOK, map[string]any{
		"results": out,
		"original": map[string]any{
			"model": orig.Model, "output": orig.Output, "cost_usd": orig.CostUSD,
			"cost_known": orig.CostKnown, "duration_ms": orig.DurationMs,
		},
		"behavioral_summary": map[string]any{
			"changed_variants": changedVariants,
			"distinct_outputs": len(outputs),
		},
		"arena_summary":    arenaSummary,
		"policy_impact":   "unknown",
		"tool_coverage":   toolCoverage,
		"tool_calls_used": toolCallsUsed,
		"tool_incomplete": incomplete,
	})
}

// replayCost prices a replay like ingest would: workspace prices first, then
// list prices; unknown when neither covers the model.
func (s *Server) replayCost(r *http.Request, provider string, res replay.Result) (float64, bool) {
	if s.Config != nil {
		if c, err := s.Config.GetSDKConfig(r.Context(), tenantFrom(r.Context())); err == nil {
			if t := sdkconfig.PriceTable(c.Prices); t != nil {
				if _, ok := t.Lookup(provider, res.Model); ok {
					return t.Compute(provider, res.Model, res.InputTokens, res.OutputTokens, res.CachedTokens)
				}
			}
		}
	}
	return s.Prices.Compute(provider, res.Model, res.InputTokens, res.OutputTokens, res.CachedTokens)
}
