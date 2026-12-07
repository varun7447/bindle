package api

import (
	"net/http"
	"strings"

	"github.com/bindle-ai/bindle/backend/internal/query"
)

// GET /api/traces/{id}/graph returns the directional run graph rooted at a
// trace. It is a projection of stored OTel links, not a second trace store.
func (s *Server) traceGraph(w http.ResponseWriter, r *http.Request) {
	id := strings.ToLower(r.PathValue("id"))
	if !traceIDRe.MatchString(id) {
		badRequest(w, "trace id must be 32 hex characters")
		return
	}
	trace, err := s.Store.GetTrace(r.Context(), tenantFrom(r.Context()), id, 1)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	links := []query.TraceLink{}
	if ls, ok := s.Store.(query.LinkStore); ok {
		links, err = ls.TraceLinks(r.Context(), tenantFrom(r.Context()), id, 100)
		if err != nil {
			s.storeError(w, r, err)
			return
		}
	}
	writeJSON(w, http.StatusOK, query.BuildTraceGraph(trace.Run, links))
}
