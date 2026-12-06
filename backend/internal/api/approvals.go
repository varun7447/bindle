package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/bindle-ai/bindle/backend/internal/control"
)

type ApprovalStore interface {
	ListApprovalRequests(ctx context.Context, tenant, status string, limit int) ([]control.ApprovalRequest, error)
	DecideApproval(ctx context.Context, tenant, userID, id, decision, comment string) (control.ApprovalRequest, control.ApprovalDecision, error)
	ListApprovalDecisions(ctx context.Context, tenant, id string, limit int) ([]control.ApprovalDecision, error)
}

func (s *Server) approvalRoutes(api *http.ServeMux) {
	api.HandleFunc("GET /api/approvals", s.listApprovals)
	api.HandleFunc("POST /api/approvals/{id}/decision", s.decideApproval)
	api.HandleFunc("GET /api/approvals/{id}/history", s.approvalHistory)
}

func (s *Server) approvalsOn(w http.ResponseWriter) bool {
	if s.Approvals == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "approval workflow is not configured")
		return false
	}
	return true
}

func (s *Server) listApprovals(w http.ResponseWriter, r *http.Request) {
	if !s.approvalsOn(w) {
		return
	}
	status := strings.TrimSpace(r.URL.Query().Get("status"))
	limit := 50
	if raw := strings.TrimSpace(r.URL.Query().Get("limit")); raw != "" {
		if _, err := fmt.Sscanf(raw, "%d", &limit); err != nil || limit < 1 || limit > 100 {
			badRequest(w, "limit must be between 1 and 100")
			return
		}
	}
	requests, err := s.Approvals.ListApprovalRequests(r.Context(), tenantFrom(r.Context()), status, limit)
	if err != nil {
		badRequest(w, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"requests": requests})
}

func (s *Server) approvalID(w http.ResponseWriter, r *http.Request) (string, bool) {
	if !s.approvalsOn(w) {
		return "", false
	}
	id := r.PathValue("id")
	if len(id) != 23 || !strings.HasPrefix(id, "ar_") {
		badRequest(w, "invalid approval request ID")
		return "", false
	}
	return id, true
}

func (s *Server) decideApproval(w http.ResponseWriter, r *http.Request) {
	id, ok := s.approvalID(w, r)
	if !ok {
		return
	}
	p := principalFrom(r.Context())
	if !p.CanManageKeys() {
		writeError(w, http.StatusForbidden, "forbidden", "only owners and admins can decide approvals")
		return
	}
	var body struct {
		Decision string `json:"decision"`
		Comment  string `json:"comment"`
	}
	if !decodeBodyLimit(w, r, &body, maxEvalBodyBytes) {
		return
	}
	request, decision, err := s.Approvals.DecideApproval(r.Context(), p.TenantID, p.UserID, id,
		strings.TrimSpace(body.Decision), strings.TrimSpace(body.Comment))
	if err != nil {
		if errors.Is(err, control.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "approval request not found")
			return
		}
		badRequest(w, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"request": request, "decision": decision})
}

func (s *Server) approvalHistory(w http.ResponseWriter, r *http.Request) {
	id, ok := s.approvalID(w, r)
	if !ok {
		return
	}
	history, err := s.Approvals.ListApprovalDecisions(r.Context(), tenantFrom(r.Context()), id, 100)
	if err != nil {
		if errors.Is(err, control.ErrNotFound) {
			writeError(w, http.StatusNotFound, "not_found", "approval request not found")
			return
		}
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"request_id": id, "decisions": history})
}
