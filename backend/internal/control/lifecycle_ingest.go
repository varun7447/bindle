package control

import (
	"context"
	"database/sql"
)

// LifecycleIngestor records SDK lifecycle events through the narrowly scoped
// control.record_execution_lifecycle function. It is used with the ingest
// database role, which has no direct table privileges.
type LifecycleIngestor struct {
	DB *sql.DB
}

func (s *LifecycleIngestor) RecordLifecycle(ctx context.Context, tenant, traceID, state, reason, ref string) error {
	if s == nil || s.DB == nil {
		return nil
	}
	_, err := s.DB.ExecContext(ctx,
		`SELECT control.record_execution_lifecycle($1, $2, $3, $4, $5)`,
		tenant, traceID, state, reason, ref)
	return err
}

type ApprovalIngestor struct {
	DB *sql.DB
}

func (s *ApprovalIngestor) RecordApprovalRequest(ctx context.Context, tenant, traceID, title, reason, ref string) error {
	if s == nil || s.DB == nil {
		return nil
	}
	_, err := s.DB.ExecContext(ctx,
		`SELECT control.record_approval_request($1, $2, $3, $4, $5)`,
		tenant, traceID, title, reason, ref)
	return err
}
