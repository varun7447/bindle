package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/lifecycle"
)

type ExecutionLifecycleStore interface {
	GetExecutionLifecycle(ctx context.Context, tenant, traceID string) (control.ExecutionLifecycle, []control.ExecutionLifecycleEvent, bool, error)
	TransitionExecution(ctx context.Context, tenant, traceID, actor string, next lifecycle.State, reason, ref string) (control.ExecutionLifecycle, error)
}

type lifecycleTransitionRequest struct {
	State  string `json:"state"`
	Reason string `json:"reason,omitempty"`
	Ref    string `json:"ref,omitempty"`
}

type lifecycleJSON struct {
	Current control.ExecutionLifecycle        `json:"current"`
	Events  []control.ExecutionLifecycleEvent `json:"events"`
}

func lifecycleOutput(current control.ExecutionLifecycle, events []control.ExecutionLifecycleEvent) lifecycleJSON {
	if events == nil {
		events = []control.ExecutionLifecycleEvent{}
	}
	return lifecycleJSON{Current: current, Events: events}
}

// GET /api/traces/{id}/lifecycle
func (s *Server) getExecutionLifecycle(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !traceIDRe.MatchString(id) {
		badRequest(w, "trace id must be 32 lowercase hex characters")
		return
	}
	if s.Lifecycle == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "execution lifecycle is not configured")
		return
	}
	current, events, ok, err := s.Lifecycle.GetExecutionLifecycle(r.Context(), tenantFrom(r.Context()), id)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	if !ok {
		writeError(w, http.StatusNotFound, "not_found", "execution lifecycle does not exist")
		return
	}
	writeJSON(w, http.StatusOK, lifecycleOutput(current, events))
}

// POST /api/traces/{id}/lifecycle
//
// This management endpoint is intentionally owner/admin-only. Agent SDKs
// should eventually emit the same transition contract from their durable
// worker integrations; the control-plane API is useful for operators and
// migration tooling in the meantime.
func (s *Server) transitionExecution(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !traceIDRe.MatchString(id) {
		badRequest(w, "trace id must be 32 lowercase hex characters")
		return
	}
	if s.Lifecycle == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "execution lifecycle is not configured")
		return
	}
	p := principalFrom(r.Context())
	if !p.CanManageKeys() {
		writeError(w, http.StatusForbidden, "forbidden", "only owners and admins can update execution lifecycle")
		return
	}
	var req lifecycleTransitionRequest
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
	if err := dec.Decode(&req); err != nil {
		badRequest(w, "request body must be valid JSON")
		return
	}
	state, err := lifecycle.ParseState(strings.TrimSpace(req.State))
	if err != nil {
		badRequest(w, err.Error())
		return
	}
	current, err := s.Lifecycle.TransitionExecution(r.Context(), p.TenantID, id, p.UserID, state,
		strings.TrimSpace(req.Reason), strings.TrimSpace(req.Ref))
	if err != nil {
		if errors.Is(err, control.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "execution lifecycle does not exist")
			return
		}
		if strings.HasPrefix(err.Error(), "lifecycle:") {
			badRequest(w, err.Error())
			return
		}
		s.storeError(w, r, err)
		return
	}
	_, events, _, err := s.Lifecycle.GetExecutionLifecycle(r.Context(), p.TenantID, id)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, lifecycleOutput(current, events))
}
