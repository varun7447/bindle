package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/evals"
	"github.com/bindle-ai/bindle/backend/internal/query"
)

type ReviewStore interface {
	EnsureReviewCase(ctx context.Context, tenant, userID, traceID, source string) (control.ReviewCase, error)
	ListReviewCases(ctx context.Context, tenant, status string, limit int) ([]control.ReviewCase, error)
	DecideReviewCase(ctx context.Context, tenant, userID, id, decision, label, comment string, outcomeSuccess *bool) (control.ReviewCase, control.ReviewDecision, error)
	ListReviewDecisions(ctx context.Context, tenant, caseID string, limit int) ([]control.ReviewDecision, error)
	ReviewStats(ctx context.Context, tenant string) (control.ReviewStats, error)
}

type reviewCaseResponse struct {
	Case control.ReviewCase `json:"case"`
	Run  evals.Run          `json:"run"`
}

func (s *Server) reviewRoutes(api *http.ServeMux) {
	api.HandleFunc("GET /api/review-queue", s.reviewQueue)
	api.HandleFunc("POST /api/review-cases/{id}/decision", s.decideReviewCase)
	api.HandleFunc("POST /api/review-cases/{id}/promote", s.promoteReviewCase)
	api.HandleFunc("GET /api/review-cases/{id}/history", s.reviewHistory)
	api.HandleFunc("GET /api/review-stats", s.reviewStats)
}

func (s *Server) reviewsOn(w http.ResponseWriter) bool {
	if s.Reviews == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "review queue is not configured")
		return false
	}
	if s.Evals == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "evals are not configured")
		return false
	}
	return true
}

func (s *Server) reviewSourceRuns(ctx context.Context, tenant string, now time.Time, kind string, limit int) ([]evals.Run, error) {
	f := query.ProblemFilter{Kind: kind, From: now.Add(-7 * 24 * time.Hour), To: now, Limit: limit}
	ids, err := s.Store.ProblemRuns(ctx, tenant, f)
	if err != nil {
		return nil, err
	}
	return s.Store.RunsForEval(ctx, tenant, ids)
}

func (s *Server) reviewQueue(w http.ResponseWriter, r *http.Request) {
	if !s.reviewsOn(w) {
		return
	}
	status := r.URL.Query().Get("status")
	if status != "" && status != "open" && status != "accepted" && status != "rejected" && status != "uncertain" {
		badRequest(w, "status must be open, accepted, rejected or uncertain")
		return
	}
	limit := 50
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if _, err := fmt.Sscanf(raw, "%d", &limit); err != nil || limit < 10 || limit > 100 {
			badRequest(w, "limit must be between 10 and 100")
			return
		}
	}
	sourceFilter := r.URL.Query().Get("source")
	if sourceFilter != "" && sourceFilter != "all" && sourceFilter != query.SourceFailedRuns &&
		sourceFilter != query.SourceNegativeFeedback && sourceFilter != query.SourceFailedScore {
		badRequest(w, "source must be all, failed_runs, negative_feedback or failed_score")
		return
	}
	p := principalFrom(r.Context())
	sources := []struct {
		kind  string
		label string
	}{
		{query.SourceFailedRuns, "failed run"},
		{query.SourceNegativeFeedback, "negative feedback"},
		{query.SourceFailedScore, "failed score"},
	}
	seen := map[string]bool{}
	for _, source := range sources {
		if sourceFilter != "" && sourceFilter != "all" && sourceFilter != source.kind {
			continue
		}
		runs, err := s.reviewSourceRuns(r.Context(), p.TenantID, s.now(), source.kind, limit)
		if err != nil {
			s.storeError(w, r, err)
			return
		}
		for _, run := range runs {
			if seen[run.TraceID] {
				continue
			}
			seen[run.TraceID] = true
			if _, err := s.Reviews.EnsureReviewCase(r.Context(), p.TenantID, p.UserID, run.TraceID, source.label); err != nil {
				s.storeError(w, r, err)
				return
			}
		}
	}
	cases, err := s.Reviews.ListReviewCases(r.Context(), p.TenantID, status, limit)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	ids := make([]string, 0, len(cases))
	for _, c := range cases {
		ids = append(ids, c.TraceID)
	}
	runs, err := s.Store.RunsForEval(r.Context(), p.TenantID, ids)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	byID := map[string]evals.Run{}
	for _, run := range runs {
		byID[run.TraceID] = run
	}
	out := make([]reviewCaseResponse, 0, len(cases))
	for _, c := range cases {
		if run, ok := byID[c.TraceID]; ok {
			out = append(out, reviewCaseResponse{Case: c, Run: run})
		}
	}
	stats, err := s.Reviews.ReviewStats(r.Context(), p.TenantID)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"window": "7d", "source": sourceFilter, "cases": out, "stats": stats})
}

func (s *Server) reviewCaseID(w http.ResponseWriter, r *http.Request) (string, bool) {
	if !s.reviewsOn(w) {
		return "", false
	}
	id := r.PathValue("id")
	if !strings.HasPrefix(id, "rc_") || len(id) != 23 {
		badRequest(w, "invalid review case ID")
		return "", false
	}
	return id, true
}

func (s *Server) decideReviewCase(w http.ResponseWriter, r *http.Request) {
	id, ok := s.reviewCaseID(w, r)
	if !ok {
		return
	}
	var b struct {
		Decision       string `json:"decision"`
		Label          string `json:"label"`
		Comment        string `json:"comment"`
		OutcomeSuccess *bool  `json:"outcome_success"`
	}
	if !decodeBodyLimit(w, r, &b, maxEvalBodyBytes) {
		return
	}
	p := principalFrom(r.Context())
	out, audit, err := s.Reviews.DecideReviewCase(r.Context(), p.TenantID, p.UserID, id, b.Decision, b.Label, b.Comment, b.OutcomeSuccess)
	if err != nil {
		badRequest(w, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"case": out, "decision": audit})
}

func (s *Server) promoteReviewCase(w http.ResponseWriter, r *http.Request) {
	id, ok := s.reviewCaseID(w, r)
	if !ok {
		return
	}
	var b struct {
		DatasetID string `json:"dataset_id"`
	}
	if !decodeBodyLimit(w, r, &b, maxEvalBodyBytes) || !datasetIDRe.MatchString(b.DatasetID) {
		badRequest(w, "invalid dataset ID")
		return
	}
	p := principalFrom(r.Context())
	cases, err := s.Reviews.ListReviewCases(r.Context(), p.TenantID, "", 100)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	var found *control.ReviewCase
	for i := range cases {
		if cases[i].ID == id {
			found = &cases[i]
			break
		}
	}
	if found == nil {
		writeError(w, http.StatusNotFound, "not_found", "review case not found")
		return
	}
	if found.Status != "accepted" {
		badRequest(w, "only accepted review cases can be promoted")
		return
	}
	runs, err := s.Store.RunsForEval(r.Context(), p.TenantID, []string{found.TraceID})
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	if len(runs) == 0 {
		writeError(w, http.StatusNotFound, "not_found", "source run no longer exists")
		return
	}
	runs[0].Source = "human review"
	if found.Label != "" {
		runs[0].Source += ": " + found.Label
	}
	added, err := s.Evals.AddDatasetItems(r.Context(), p.TenantID, b.DatasetID, runs)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"added": added, "trace_id": found.TraceID})
}

func (s *Server) reviewHistory(w http.ResponseWriter, r *http.Request) {
	id, ok := s.reviewCaseID(w, r)
	if !ok {
		return
	}
	history, err := s.Reviews.ListReviewDecisions(r.Context(), tenantFrom(r.Context()), id, 100)
	if err != nil {
		if errors.Is(err, control.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "review case not found")
			return
		}
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"case_id": id, "decisions": history})
}

func (s *Server) reviewStats(w http.ResponseWriter, r *http.Request) {
	if !s.reviewsOn(w) {
		return
	}
	stats, err := s.Reviews.ReviewStats(r.Context(), tenantFrom(r.Context()))
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, stats)
}
