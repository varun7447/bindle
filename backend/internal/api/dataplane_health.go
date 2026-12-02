package api

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/bindle-ai/bindle/backend/internal/auth"
	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/dataplane"
)

// ManagementKeyResolver authenticates management keys without exposing their
// secret or allowing the caller to choose a tenant.
type ManagementKeyResolver interface {
	Resolve(ctx context.Context, key string) (control.MgmtPrincipal, bool, error)
}

// dataPlaneHealth handles the private runtime-to-control-plane heartbeat.
// It is intentionally separate from the console session API.
func (s *Server) dataPlaneHealth(w http.ResponseWriter, r *http.Request) {
	if s.DataPlanes == nil || s.MgmtResolver == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "data-plane health is not configured")
		return
	}
	if r.Method != http.MethodPut {
		w.Header().Set("Allow", http.MethodPut)
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
		return
	}
	key := auth.KeyFromRequest(r)
	principal, ok, err := s.MgmtResolver.Resolve(r.Context(), key)
	if err != nil {
		s.logger().Error("management key lookup failed", "err", err)
		w.Header().Set("Retry-After", "5")
		writeError(w, http.StatusServiceUnavailable, "unavailable", "temporarily unavailable")
		return
	}
	if !ok {
		w.Header().Set("WWW-Authenticate", `Bearer realm="bindle-management"`)
		writeError(w, http.StatusUnauthorized, "unauthenticated", "a management key is required")
		return
	}
	if !principal.Has(control.ScopeDataPlaneHealth) {
		writeError(w, http.StatusForbidden, "forbidden", "this management key does not have the data-plane health scope")
		return
	}
	if !s.Limiter.Allow("mgmt:"+principal.TenantID, 1) {
		w.Header().Set("Retry-After", "2")
		writeError(w, http.StatusTooManyRequests, "rate_limited", "too many requests")
		return
	}
	id := strings.TrimPrefix(r.URL.Path, "/internal/data-planes/")
	id = strings.TrimSuffix(id, "/health")
	if id == "" {
		badRequest(w, "data-plane ID is required")
		return
	}
	var body dataplane.Health
	if !decodeBodyLimit(w, r, &body, 16<<10) {
		return
	}
	body.DataPlaneID = id
	record, err := s.DataPlanes.UpdateDataPlaneHealth(r.Context(), principal.TenantID, body)
	if err != nil {
		switch {
		case errors.Is(err, control.ErrNotFound):
			writeError(w, http.StatusNotFound, "not_found", "data plane not found")
		case errors.Is(err, control.ErrImmutable):
			writeError(w, http.StatusConflict, "conflict", "health contract does not match the registered data plane")
		case isDataPlaneBadRequest(err):
			badRequest(w, err.Error())
		default:
			s.logger().Error("data-plane health update failed", "tenant", principal.TenantID, "err", err)
			writeError(w, http.StatusInternalServerError, "internal", "internal error")
		}
		return
	}
	writeJSON(w, http.StatusOK, record)
}
