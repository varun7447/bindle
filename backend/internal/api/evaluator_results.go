package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/evaluator"
)

// EvaluatorResultStore stores customer-run, signed evaluator results.
// The authenticated request supplies tenant identity; it is never accepted
// from the signed payload.
type EvaluatorResultStore interface {
	PutEvaluatorResult(ctx context.Context, tenant string, result evaluator.Result, digest string, envelope json.RawMessage) (control.EvaluatorResultRecord, error)
	GetEvaluatorResult(ctx context.Context, tenant, id string) (control.EvaluatorResultRecord, error)
	ListEvaluatorResults(ctx context.Context, tenant, datasetID string) ([]control.EvaluatorResultRecord, error)
}

var evaluatorResultIDRe = regexp.MustCompile(`^evr_[0-9a-f]{20}$`)

type evaluatorResultResponse struct {
	Result    evaluator.Result `json:"result"`
	Digest    string           `json:"digest"`
	CreatedAt string           `json:"created_at"`
}

func (s *Server) evaluatorResultsOn(w http.ResponseWriter) bool {
	if s.EvaluatorResults == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "evaluator results are not configured")
		return false
	}
	return true
}

// POST /api/evaluator-results accepts one signed, payload-free result from a
// customer-run evaluator.
func (s *Server) putEvaluatorResult(w http.ResponseWriter, r *http.Request) {
	if !s.evaluatorResultsOn(w) {
		return
	}
	var result evaluator.Result
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&result); err != nil {
		badRequest(w, "invalid JSON body")
		return
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		badRequest(w, "request body must contain one JSON object")
		return
	}
	if err := evaluator.Verify(result); err != nil {
		badRequest(w, err.Error())
		return
	}
	digest, err := evaluator.EvidenceDigest(result)
	if err != nil {
		badRequest(w, err.Error())
		return
	}
	envelope, err := json.Marshal(result)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	record, err := s.EvaluatorResults.PutEvaluatorResult(
		r.Context(), tenantFrom(r.Context()), result, digest, envelope,
	)
	if err != nil {
		switch {
		case errors.Is(err, control.ErrNotFound):
			writeError(w, http.StatusNotFound, "not_found", "the referenced dataset item was not found")
		case errors.Is(err, control.ErrStale):
			writeError(w, http.StatusConflict, "stale", "the evaluator result targets an older dataset revision")
		case errors.Is(err, control.ErrImmutable):
			writeError(w, http.StatusConflict, "conflict", "that evaluator result ID is already used")
		default:
			s.storeError(w, r, err)
		}
		return
	}
	writeJSON(w, http.StatusCreated, evaluatorResultResponse{
		Result: result, Digest: record.Digest, CreatedAt: record.CreatedAt.Format("2006-01-02T15:04:05.999999999Z07:00"),
	})
}

// GET /api/evaluator-results/{id} returns one tenant-scoped signed result.
func (s *Server) getEvaluatorResult(w http.ResponseWriter, r *http.Request) {
	if !s.evaluatorResultsOn(w) {
		return
	}
	id := r.PathValue("id")
	if !evaluatorResultIDRe.MatchString(id) {
		badRequest(w, "invalid evaluator result ID")
		return
	}
	record, err := s.EvaluatorResults.GetEvaluatorResult(r.Context(), tenantFrom(r.Context()), id)
	if err != nil {
		if errors.Is(err, control.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "evaluator result not found")
			return
		}
		s.storeError(w, r, err)
		return
	}
	var result evaluator.Result
	if err := json.Unmarshal(record.Envelope, &result); err != nil || evaluator.Verify(result) != nil {
		s.logger().Error("evaluator result envelope failed verification", "result_id", id)
		writeError(w, http.StatusInternalServerError, "internal", "stored evaluator result is invalid")
		return
	}
	writeJSON(w, http.StatusOK, evaluatorResultResponse{
		Result: result, Digest: record.Digest, CreatedAt: record.CreatedAt.Format("2006-01-02T15:04:05.999999999Z07:00"),
	})
}
