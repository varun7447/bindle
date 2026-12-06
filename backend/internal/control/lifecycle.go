package control

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/lifecycle"
)

type ExecutionLifecycle struct {
	TraceID   string          `json:"trace_id"`
	State     lifecycle.State `json:"state"`
	Reason    string          `json:"reason,omitempty"`
	Actor     string          `json:"actor,omitempty"`
	Ref       string          `json:"ref,omitempty"`
	Version   int64           `json:"version"`
	CreatedAt time.Time       `json:"created_at"`
	UpdatedAt time.Time       `json:"updated_at"`
}

type ExecutionLifecycleEvent struct {
	ID        int64           `json:"id"`
	From      lifecycle.State `json:"from,omitempty"`
	To        lifecycle.State `json:"to"`
	Reason    string          `json:"reason,omitempty"`
	Actor     string          `json:"actor,omitempty"`
	Ref       string          `json:"ref,omitempty"`
	CreatedAt time.Time       `json:"created_at"`
}

// GetExecutionLifecycle returns the current state and its append-only event
// history. Both reads are tenant-scoped through the same transaction.
func (s *Store) GetExecutionLifecycle(ctx context.Context, tenant, traceID string) (ExecutionLifecycle, []ExecutionLifecycleEvent, bool, error) {
	var current ExecutionLifecycle
	var events []ExecutionLifecycleEvent
	err := s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		err := tx.QueryRowContext(ctx, `SELECT trace_id, state, reason, actor, ref, version, created_at, updated_at
			FROM control.execution_lifecycle
			WHERE tenant_id = $1 AND trace_id = $2`, tenant, traceID).Scan(
			&current.TraceID, &current.State, &current.Reason, &current.Actor,
			&current.Ref, &current.Version, &current.CreatedAt, &current.UpdatedAt)
		if errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if err != nil {
			return err
		}
		rows, err := tx.QueryContext(ctx, `SELECT id, from_state, to_state, reason, actor, ref, created_at
			FROM control.execution_lifecycle_events
			WHERE tenant_id = $1 AND trace_id = $2
			ORDER BY id`, tenant, traceID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var event ExecutionLifecycleEvent
			if err := rows.Scan(&event.ID, &event.From, &event.To, &event.Reason,
				&event.Actor, &event.Ref, &event.CreatedAt); err != nil {
				return err
			}
			events = append(events, event)
		}
		return rows.Err()
	})
	if errors.Is(err, sql.ErrNoRows) {
		return ExecutionLifecycle{}, nil, false, nil
	}
	return current, events, err == nil, err
}

// TransitionExecution applies one validated transition and records it in the
// same transaction. SELECT FOR UPDATE makes concurrent transitions linear.
func (s *Store) TransitionExecution(ctx context.Context, tenant, traceID, actor string, next lifecycle.State, reason, ref string) (ExecutionLifecycle, error) {
	var out ExecutionLifecycle
	err := s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		var current lifecycle.State
		var version int64
		err := tx.QueryRowContext(ctx, `SELECT state, version FROM control.execution_lifecycle
			WHERE tenant_id = $1 AND trace_id = $2 FOR UPDATE`, tenant, traceID).Scan(&current, &version)
		if errors.Is(err, sql.ErrNoRows) {
			current = ""
			version = 0
		} else if err != nil {
			return err
		}
		if err := lifecycle.Transition(current, next); err != nil {
			return err
		}
		if version == 0 {
			version = 1
			if _, err := tx.ExecContext(ctx, `INSERT INTO control.execution_lifecycle
				(tenant_id, trace_id, state, reason, actor, ref, version)
				VALUES ($1, $2, $3, $4, $5, $6, $7)`,
				tenant, traceID, next, reason, actor, ref, version); err != nil {
				return err
			}
		} else {
			version++
			if _, err := tx.ExecContext(ctx, `UPDATE control.execution_lifecycle
				SET state = $3, reason = $4, actor = $5, ref = $6, version = $7, updated_at = now()
				WHERE tenant_id = $1 AND trace_id = $2`,
				tenant, traceID, next, reason, actor, ref, version); err != nil {
				return err
			}
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO control.execution_lifecycle_events
			(tenant_id, trace_id, from_state, to_state, reason, actor, ref)
			VALUES ($1, $2, $3, $4, $5, $6, $7)`,
			tenant, traceID, current, next, reason, actor, ref); err != nil {
			return err
		}
		return tx.QueryRowContext(ctx, `SELECT trace_id, state, reason, actor, ref, version, created_at, updated_at
			FROM control.execution_lifecycle WHERE tenant_id = $1 AND trace_id = $2`,
			tenant, traceID).Scan(&out.TraceID, &out.State, &out.Reason, &out.Actor,
			&out.Ref, &out.Version, &out.CreatedAt, &out.UpdatedAt)
	})
	return out, err
}
