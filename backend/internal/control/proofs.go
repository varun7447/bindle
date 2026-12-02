package control

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/alerts"
)

var (
	proofIDRe       = regexp.MustCompile(`^proof_[0-9a-f]{20}$`)
	proofHashRe     = regexp.MustCompile(`^[0-9a-f]{64}$`)
	proofRecordCols = `id, tenant_id, evidence_sha256, pack, created_at`
)

// ProofRecord is an immutable, tenant-scoped Proof Pack record.
type ProofRecord struct {
	ID             string          `json:"proof_id"`
	TenantID       string          `json:"-"`
	EvidenceSHA256 string          `json:"evidence_sha256"`
	Pack           json.RawMessage `json:"pack"`
	CreatedAt      time.Time       `json:"created_at"`
}

func scanProof(sc interface{ Scan(...any) error }) (ProofRecord, error) {
	var out ProofRecord
	var raw []byte
	err := sc.Scan(&out.ID, &out.TenantID, &out.EvidenceSHA256, &raw, &out.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return out, ErrNotFound
	}
	if err != nil {
		return out, err
	}
	out.Pack = append(json.RawMessage(nil), raw...)
	out.CreatedAt = out.CreatedAt.UTC()
	return out, nil
}

// PutProof appends a Proof Pack. Repeating the same ID and evidence hash is
// idempotent; changing an existing record is rejected.
func (s *Store) PutProof(ctx context.Context, tenant, id, evidenceSHA256 string, pack json.RawMessage) (out ProofRecord, err error) {
	if !proofIDRe.MatchString(id) {
		return out, errors.New("control: invalid proof ID")
	}
	if !proofHashRe.MatchString(evidenceSHA256) {
		return out, errors.New("control: invalid proof evidence hash")
	}
	if !json.Valid(pack) {
		return out, errors.New("control: invalid proof JSON")
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `INSERT INTO control.proofs (id, tenant_id, evidence_sha256, pack)
			VALUES ($1, $2, $3, $4::jsonb)
			ON CONFLICT (id) DO NOTHING`, id, tenant, evidenceSHA256, []byte(pack)); err != nil {
			return err
		}
		var scanErr error
		out, scanErr = scanProof(tx.QueryRowContext(ctx, `SELECT `+proofRecordCols+`
			FROM control.proofs WHERE id = $1`, id))
		if scanErr != nil {
			return scanErr
		}
		if out.EvidenceSHA256 != evidenceSHA256 {
			return ErrImmutable
		}
		return nil
	})
	return out, err
}

// GetProof returns one immutable Proof Pack for the tenant.
func (s *Store) GetProof(ctx context.Context, tenant, id string) (out ProofRecord, err error) {
	if !proofIDRe.MatchString(id) {
		return out, errors.New("control: invalid proof ID")
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		out, err = scanProof(tx.QueryRowContext(ctx, `SELECT `+proofRecordCols+`
			FROM control.proofs WHERE id = $1`, id))
		return err
	})
	return out, err
}

// RecentProofs returns payload-free Proof Pack metadata for alert evaluation.
// The alert worker never receives prompts, outputs or the full proof JSON.
func (s *Store) RecentProofs(ctx context.Context, tenant string, from, to time.Time) (out []alerts.ProofSignal, err error) {
	out = []alerts.ProofSignal{}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT id, COALESCE(pack->>'completeness', ''),
			COALESCE(pack->'decision'->>'status', ''),
			COALESCE(pack->'reconciliation'->>'status', ''), created_at
			FROM control.proofs
			WHERE tenant_id = $1 AND created_at >= $2 AND created_at < $3
			ORDER BY created_at DESC, id DESC
			LIMIT 10000`, tenant, from, to)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p alerts.ProofSignal
			if err := rows.Scan(&p.ID, &p.Completeness, &p.Decision, &p.Reconciliation, &p.CreatedAt); err != nil {
				return err
			}
			p.CreatedAt = p.CreatedAt.UTC()
			out = append(out, p)
		}
		return rows.Err()
	})
	return out, err
}
