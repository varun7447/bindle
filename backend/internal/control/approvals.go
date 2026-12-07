package control

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

type ApprovalRequest struct {
	ID          string     `json:"id"`
	TraceID     string     `json:"trace_id"`
	Title       string     `json:"title"`
	Reason      string     `json:"reason,omitempty"`
	Ref         string     `json:"ref,omitempty"`
	Status      string     `json:"status"`
	Decision    string     `json:"decision,omitempty"`
	Comment     string     `json:"comment,omitempty"`
	RequestedBy string     `json:"requested_by,omitempty"`
	DecidedBy   string     `json:"decided_by,omitempty"`
	ExpiresAt   *time.Time `json:"expires_at,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
	DecidedAt   *time.Time `json:"decided_at,omitempty"`
}

type ApprovalDecision struct {
	ID             string    `json:"id"`
	RequestID      string    `json:"request_id"`
	PreviousStatus string    `json:"previous_status"`
	Decision       string    `json:"decision"`
	Comment        string    `json:"comment,omitempty"`
	DecidedBy      string    `json:"decided_by,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
}

func (s *Store) ListApprovalRequests(ctx context.Context, tenant, status string, limit int) ([]ApprovalRequest, error) {
	if status != "" && status != "open" && status != "approved" && status != "rejected" && status != "expired" {
		return nil, errors.New("invalid approval status")
	}
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	out := []ApprovalRequest{}
	err := s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT id, trace_id, title, reason, ref, status,
			decision, comment, requested_by, decided_by, expires_at, created_at, decided_at
			FROM control.approval_requests
			WHERE tenant_id = $1 AND ($2 = '' OR status = $2)
			ORDER BY created_at DESC, id DESC LIMIT $3`, tenant, status, limit)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var request ApprovalRequest
			if err := rows.Scan(&request.ID, &request.TraceID, &request.Title, &request.Reason,
				&request.Ref, &request.Status, &request.Decision, &request.Comment,
				&request.RequestedBy, &request.DecidedBy, &request.ExpiresAt,
				&request.CreatedAt, &request.DecidedAt); err != nil {
				return err
			}
			request.CreatedAt = request.CreatedAt.UTC()
			if request.ExpiresAt != nil {
				t := request.ExpiresAt.UTC()
				request.ExpiresAt = &t
			}
			if request.DecidedAt != nil {
				t := request.DecidedAt.UTC()
				request.DecidedAt = &t
			}
			out = append(out, request)
		}
		return rows.Err()
	})
	return out, err
}

func (s *Store) DecideApproval(ctx context.Context, tenant, userID, id, decision, comment string) (ApprovalRequest, ApprovalDecision, error) {
	decision = strings.TrimSpace(decision)
	if decision != "approved" && decision != "rejected" {
		return ApprovalRequest{}, ApprovalDecision{}, errors.New("decision must be approved or rejected")
	}
	if len(comment) > 2000 {
		return ApprovalRequest{}, ApprovalDecision{}, errors.New("approval comment is too long")
	}
	var request ApprovalRequest
	var audit ApprovalDecision
	err := s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		var previous string
		if err := tx.QueryRowContext(ctx, `SELECT status FROM control.approval_requests
			WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, tenant, id).Scan(&previous); errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return err
		}
		if previous != "open" {
			return errors.New("approval request is no longer open")
		}
		auditID, err := newID("ad_")
		if err != nil {
			return err
		}
		if err := tx.QueryRowContext(ctx, `UPDATE control.approval_requests
			SET status = $3, decision = $3, comment = $4, decided_by = $5, decided_at = now()
			WHERE tenant_id = $1 AND id = $2
			RETURNING id, trace_id, title, reason, ref, status, decision, comment,
				requested_by, decided_by, expires_at, created_at, decided_at`,
			tenant, id, decision, comment, optUser(userID)).Scan(
			&request.ID, &request.TraceID, &request.Title, &request.Reason, &request.Ref,
			&request.Status, &request.Decision, &request.Comment, &request.RequestedBy,
			&request.DecidedBy, &request.ExpiresAt, &request.CreatedAt, &request.DecidedAt); err != nil {
			return err
		}
		if err := tx.QueryRowContext(ctx, `INSERT INTO control.approval_decisions
			(id, tenant_id, request_id, previous_status, decision, comment, decided_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING created_at`,
			auditID, tenant, id, previous, decision, comment, optUser(userID)).Scan(&audit.CreatedAt); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO control.approval_outbox
			(tenant_id, request_id, event_type, payload)
			VALUES ($1, $2, 'decided',
				jsonb_build_object('request_id', $2, 'trace_id', $3, 'decision', $4,
					'comment', $5, 'decided_by', $6))`,
			tenant, id, request.TraceID, decision, comment, userID); err != nil {
			return err
		}
		// Approval is evidence for the execution. Resume approved work and
		// cancel rejected work when the lifecycle is present.
		next := "cancelled"
		if decision == "approved" {
			next = "resumed"
		}
		var lifecycleVersion int64
		if err := tx.QueryRowContext(ctx, `SELECT version
			FROM control.execution_lifecycle
			WHERE tenant_id = $1 AND trace_id = $2
			  AND state = 'waiting_for_approval' FOR UPDATE`,
			tenant, request.TraceID).Scan(&lifecycleVersion); err == nil {
			lifecycleVersion++
			if _, err := tx.ExecContext(ctx, `UPDATE control.execution_lifecycle
				SET state = $3, reason = $4, actor = $5, ref = $6,
					version = $7, updated_at = now()
				WHERE tenant_id = $1 AND trace_id = $2`,
				tenant, request.TraceID, next, "approval "+decision, userID, id, lifecycleVersion); err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, `INSERT INTO control.execution_lifecycle_events
				(tenant_id, trace_id, from_state, to_state, reason, actor, ref)
				VALUES ($1, $2, 'waiting_for_approval', $3, $4, $5, $6)`,
				tenant, request.TraceID, next, "approval "+decision, userID, id); err != nil {
				return err
			}
		} else if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		return nil
	})
	request.CreatedAt = request.CreatedAt.UTC()
	audit.CreatedAt = audit.CreatedAt.UTC()
	return request, audit, err
}

func (s *Store) ListApprovalDecisions(ctx context.Context, tenant, id string, limit int) ([]ApprovalDecision, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	out := []ApprovalDecision{}
	err := s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT id, request_id, previous_status,
			decision, comment, decided_by, created_at
			FROM control.approval_decisions
			WHERE tenant_id = $1 AND request_id = $2
			ORDER BY created_at DESC, id DESC LIMIT $3`, tenant, id, limit)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var d ApprovalDecision
			if err := rows.Scan(&d.ID, &d.RequestID, &d.PreviousStatus, &d.Decision,
				&d.Comment, &d.DecidedBy, &d.CreatedAt); err != nil {
				return err
			}
			d.CreatedAt = d.CreatedAt.UTC()
			out = append(out, d)
		}
		return rows.Err()
	})
	return out, err
}
