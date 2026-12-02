package api

import (
	"net/http"
	"strings"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/outcomes"
)

// GET /api/traces/{id}/outcomes: payload-free business outcome evidence
// matched to one trace. Pending and unmatched events intentionally remain in
// the workspace outcome queue because they cannot be attributed to a run.
func (s *Server) traceOutcomes(w http.ResponseWriter, r *http.Request) {
	if !s.outcomesOn(w, r) {
		return
	}
	id := strings.ToLower(r.PathValue("id"))
	if !traceIDRe.MatchString(id) {
		badRequest(w, "invalid trace id")
		return
	}
	store, ok := s.Store.(outcomeSignalStore)
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "outcome lineage is not available")
		return
	}
	signals, err := store.MatchedOutcomeSignals(r.Context(), tenantFrom(r.Context()), s.now().UTC().Add(-90*24*time.Hour), []string{id})
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	out := signals[id]
	if out == nil {
		out = []outcomes.MatchedOutcome{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"trace_id": id, "outcomes": out})
}
