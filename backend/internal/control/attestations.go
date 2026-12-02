package control

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"time"
)

var attestationIDRe = regexp.MustCompile(`^att_[0-9a-f]{20}$`)

type AttestationRecord struct {
	ID             string          `json:"attestation_id"`
	TenantID       string          `json:"-"`
	ProofID        string          `json:"proof_id"`
	EvidenceSHA256 string          `json:"evidence_sha256"`
	Attestation    json.RawMessage `json:"attestation"`
	CreatedAt      time.Time       `json:"created_at"`
}

const attestationRecordCols = `attestation_id, tenant_id, proof_id, evidence_sha256, attestation, created_at`

func scanAttestation(sc interface{ Scan(...any) error }) (AttestationRecord, error) {
	var out AttestationRecord
	var raw []byte
	err := sc.Scan(&out.ID, &out.TenantID, &out.ProofID, &out.EvidenceSHA256, &raw, &out.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return out, ErrNotFound
	}
	if err != nil {
		return out, err
	}
	out.Attestation = append(json.RawMessage(nil), raw...)
	out.CreatedAt = out.CreatedAt.UTC()
	return out, nil
}

// PutAttestation stores a verified, immutable release attestation. Repeating
// the same artifact is idempotent; a changed artifact cannot replace it.
func (s *Store) PutAttestation(ctx context.Context, tenant, id, proofID, evidenceSHA256 string, attestation json.RawMessage) (out AttestationRecord, err error) {
	if !attestationIDRe.MatchString(id) {
		return out, errors.New("control: invalid attestation ID")
	}
	if !proofIDRe.MatchString(proofID) {
		return out, errors.New("control: invalid proof ID")
	}
	if !proofHashRe.MatchString(evidenceSHA256) {
		return out, errors.New("control: invalid attestation evidence hash")
	}
	if !json.Valid(attestation) {
		return out, errors.New("control: invalid attestation JSON")
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `INSERT INTO control.release_attestations
			(tenant_id, attestation_id, proof_id, evidence_sha256, attestation)
			VALUES ($1, $2, $3, $4, $5::jsonb)
			ON CONFLICT (tenant_id, attestation_id) DO NOTHING`,
			tenant, id, proofID, evidenceSHA256, []byte(attestation)); err != nil {
			return err
		}
		var scanErr error
		out, scanErr = scanAttestation(tx.QueryRowContext(ctx, `SELECT `+attestationRecordCols+`
			FROM control.release_attestations
			WHERE tenant_id = $1 AND attestation_id = $2`, tenant, id))
		if scanErr != nil {
			return scanErr
		}
		if out.ProofID != proofID || out.EvidenceSHA256 != evidenceSHA256 ||
			string(out.Attestation) != string(attestation) {
			return ErrImmutable
		}
		return nil
	})
	return out, err
}

// GetAttestation returns the newest attestation for a tenant-scoped proof.
func (s *Store) GetAttestation(ctx context.Context, tenant, proofID string) (out AttestationRecord, err error) {
	if !proofIDRe.MatchString(proofID) {
		return out, errors.New("control: invalid proof ID")
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		out, err = scanAttestation(tx.QueryRowContext(ctx, `SELECT `+attestationRecordCols+`
			FROM control.release_attestations
			WHERE tenant_id = $1 AND proof_id = $2
			ORDER BY created_at DESC, attestation_id DESC
			LIMIT 1`, tenant, proofID))
		return err
	})
	return out, err
}
