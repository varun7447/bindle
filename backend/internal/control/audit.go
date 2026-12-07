package control

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
)

// AuditEvent is deliberately payload-free. Callers should record the
// resource identifier and stable metadata, never request bodies or secrets.
type AuditEvent struct {
	ActorID  string
	Action   string
	Resource string
	Metadata map[string]any
}

func appendAuditTx(ctx context.Context, tx *sql.Tx, tenant string, event AuditEvent) error {
	if strings.TrimSpace(event.Action) == "" {
		return errors.New("control: audit action is required")
	}
	if event.Metadata == nil {
		event.Metadata = map[string]any{}
	}
	metadata, err := json.Marshal(event.Metadata)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO control.audit_log
		(tenant_id, actor_id, action, resource, metadata)
		VALUES ($1, $2, $3, $4, $5::jsonb)`,
		tenant, strings.TrimSpace(event.ActorID), strings.TrimSpace(event.Action),
		strings.TrimSpace(event.Resource), metadata)
	return err
}

// AppendAudit records an immutable tenant-scoped control-plane action.
func (s *Store) AppendAudit(ctx context.Context, tenant string, event AuditEvent) error {
	if strings.TrimSpace(tenant) == "" {
		return errors.New("control: audit tenant is required")
	}
	if strings.TrimSpace(event.Action) == "" {
		return errors.New("control: audit action is required")
	}
	if event.Metadata == nil {
		event.Metadata = map[string]any{}
	}
	return s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		return appendAuditTx(ctx, tx, tenant, event)
	})
}
