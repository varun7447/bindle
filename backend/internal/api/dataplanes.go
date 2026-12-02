package api

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strings"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/dataplane"
)

// DataPlaneStore manages tenant-scoped deployment profiles and payload-free
// health. Implemented by *control.Store.
type DataPlaneStore interface {
	ListDataPlanes(ctx context.Context, tenant string) ([]control.DataPlaneRecord, error)
	RegisterDataPlane(ctx context.Context, tenant, userID string, in dataplane.Registration) (control.DataPlaneRecord, error)
	UpdateDataPlaneHealth(ctx context.Context, tenant string, in dataplane.Health) (control.DataPlaneRecord, error)
	AssignDataPlane(ctx context.Context, tenant, userID, dataPlaneID string) (control.DataPlaneRecord, error)
}

var dataPlaneIDRe = regexp.MustCompile(`^[a-z][a-z0-9_-]{2,63}$`)

func (s *Server) dataPlanesOn(w http.ResponseWriter) bool {
	if s.DataPlanes == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "data-plane management is not configured")
		return false
	}
	return true
}

func (s *Server) listDataPlanes(w http.ResponseWriter, r *http.Request) {
	if !s.dataPlanesOn(w) {
		return
	}
	records, err := s.DataPlanes.ListDataPlanes(r.Context(), tenantFrom(r.Context()))
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	if records == nil {
		records = []control.DataPlaneRecord{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"data_planes": records})
}

func (s *Server) registerDataPlane(w http.ResponseWriter, r *http.Request) {
	if !s.dataPlanesOn(w) {
		return
	}
	p := principalFrom(r.Context())
	if !p.CanManageKeys() {
		writeError(w, http.StatusForbidden, "forbidden", "only owners and admins can manage data planes")
		return
	}
	var body dataplane.Registration
	if !decodeBodyLimit(w, r, &body, 16<<10) {
		return
	}
	body.TenantID = p.TenantID
	if body.RegisteredAt.IsZero() {
		body.RegisteredAt = s.now()
	}
	record, err := s.DataPlanes.RegisterDataPlane(r.Context(), p.TenantID, p.UserID, body)
	if err != nil {
		if errors.Is(err, control.ErrImmutable) {
			writeError(w, http.StatusConflict, "conflict", "the data-plane contract does not match the registered profile")
			return
		}
		if isDataPlaneBadRequest(err) {
			badRequest(w, err.Error())
			return
		}
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, record)
}

func (s *Server) updateDataPlaneHealth(w http.ResponseWriter, r *http.Request) {
	if !s.dataPlanesOn(w) {
		return
	}
	p := principalFrom(r.Context())
	if !p.CanManageKeys() {
		writeError(w, http.StatusForbidden, "forbidden", "only owners and admins can update data-plane health")
		return
	}
	id := r.PathValue("id")
	if !dataPlaneIDRe.MatchString(id) {
		badRequest(w, "invalid data-plane ID")
		return
	}
	var body dataplane.Health
	if !decodeBodyLimit(w, r, &body, 16<<10) {
		return
	}
	body.DataPlaneID = id
	record, err := s.DataPlanes.UpdateDataPlaneHealth(r.Context(), p.TenantID, body)
	if err != nil {
		switch {
		case errors.Is(err, control.ErrNotFound):
			writeError(w, http.StatusNotFound, "not_found", "data plane not found")
		case errors.Is(err, control.ErrImmutable):
			writeError(w, http.StatusConflict, "conflict", "health contract does not match the registered data plane")
		case isDataPlaneBadRequest(err):
			badRequest(w, err.Error())
		default:
			s.storeError(w, r, err)
		}
		return
	}
	writeJSON(w, http.StatusOK, record)
}

func (s *Server) assignDataPlane(w http.ResponseWriter, r *http.Request) {
	if !s.dataPlanesOn(w) {
		return
	}
	p := principalFrom(r.Context())
	if !p.CanManageKeys() {
		writeError(w, http.StatusForbidden, "forbidden", "only owners and admins can assign data planes")
		return
	}
	id := r.PathValue("id")
	if !dataPlaneIDRe.MatchString(id) {
		badRequest(w, "invalid data-plane ID")
		return
	}
	record, err := s.DataPlanes.AssignDataPlane(r.Context(), p.TenantID, p.UserID, id)
	if err != nil {
		switch {
		case errors.Is(err, control.ErrNotFound):
			writeError(w, http.StatusNotFound, "not_found", "data plane not found")
		case isDataPlaneBadRequest(err):
			badRequest(w, err.Error())
		default:
			s.storeError(w, r, err)
		}
		return
	}
	writeJSON(w, http.StatusOK, record)
}

func isDataPlaneBadRequest(err error) bool {
	return err != nil && (strings.HasPrefix(err.Error(), "dataplane:") ||
		strings.HasPrefix(err.Error(), "control:"))
}
