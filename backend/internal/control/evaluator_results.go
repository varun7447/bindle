package control

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/evaluator"
)

var evaluatorResultIDRe = regexp.MustCompile(`^evr_[0-9a-f]{20}$`)

const evaluatorResultCols = `result_id, tenant_id, evaluator_id, evaluator_version, dataset_id,
dimension, dataset_revision, dataset_item_id, trace_id, agent, version, passed, score,
evidence_sha256, digest, envelope, created_at`

// EvaluatorResultRecord is the stored, immutable evaluator envelope.
type EvaluatorResultRecord struct {
	ResultID         string          `json:"result_id"`
	TenantID         string          `json:"-"`
	EvaluatorID      string          `json:"evaluator_id"`
	EvaluatorVersion string          `json:"evaluator_version"`
	Dimension        string          `json:"dimension"`
	DatasetID        string          `json:"dataset_id,omitempty"`
	DatasetRevision  int             `json:"dataset_revision,omitempty"`
	DatasetItemID    string          `json:"dataset_item_id,omitempty"`
	TraceID          string          `json:"trace_id,omitempty"`
	Agent            string          `json:"agent"`
	Version          string          `json:"version"`
	Passed           bool            `json:"passed"`
	Score            *float64        `json:"score,omitempty"`
	EvidenceSHA256   string          `json:"evidence_sha256"`
	Digest           string          `json:"digest"`
	Envelope         json.RawMessage `json:"-"`
	CreatedAt        time.Time       `json:"created_at"`
}

func scanEvaluatorResult(sc interface{ Scan(...any) error }) (EvaluatorResultRecord, error) {
	var out EvaluatorResultRecord
	var datasetID, datasetItemID, traceID sql.NullString
	var datasetRevision sql.NullInt64
	var score sql.NullFloat64
	var storedDigest string
	var raw []byte
	err := sc.Scan(
		&out.ResultID, &out.TenantID, &out.EvaluatorID, &out.EvaluatorVersion,
		&out.Dimension, &datasetID, &datasetRevision, &datasetItemID, &traceID,
		&out.Agent, &out.Version, &out.Passed, &score, &out.EvidenceSHA256,
		&storedDigest,
		&raw, &out.CreatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return out, ErrNotFound
	}
	if err != nil {
		return out, err
	}
	if score.Valid {
		out.Score = &score.Float64
	}
	if datasetID.Valid {
		out.DatasetID = datasetID.String
	}
	if datasetRevision.Valid {
		out.DatasetRevision = int(datasetRevision.Int64)
	}
	if datasetItemID.Valid {
		out.DatasetItemID = datasetItemID.String
	}
	if traceID.Valid {
		out.TraceID = traceID.String
	}
	out.Digest = storedDigest
	if out.Digest == "" {
		out.Digest = evaluatorDigest(raw)
	}
	out.Envelope = append(json.RawMessage(nil), raw...)
	out.CreatedAt = out.CreatedAt.UTC()
	return out, nil
}

// ListEvaluatorResults returns the newest customer-run results attached to a
// dataset. The dataset filter is always tenant-scoped by inTenant/RLS.
func (s *Store) ListEvaluatorResults(ctx context.Context, tenant, datasetID string) (out []EvaluatorResultRecord, err error) {
	out = []EvaluatorResultRecord{}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT `+evaluatorResultCols+`
			FROM control.evaluator_results
			WHERE dataset_id = $1
			ORDER BY created_at DESC, result_id DESC
			LIMIT 200`, datasetID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			record, err := scanEvaluatorResult(rows)
			if err != nil {
				return err
			}
			out = append(out, record)
		}
		return rows.Err()
	})
	return out, err
}

func evaluatorDigest(envelope []byte) string {
	result := evaluator.Result{}
	if json.Unmarshal(envelope, &result) != nil {
		return ""
	}
	digest, _ := evaluator.EvidenceDigest(result)
	return digest
}

// PutEvaluatorResult stores a verified result. Repeating the same result ID
// and signed envelope is idempotent; changing it is rejected.
func (s *Store) PutEvaluatorResult(ctx context.Context, tenant string, result evaluator.Result, digest string, envelope json.RawMessage) (out EvaluatorResultRecord, err error) {
	if !evaluatorResultIDRe.MatchString(result.ResultID) {
		return out, errors.New("control: invalid evaluator result ID")
	}
	if !json.Valid(envelope) {
		return out, errors.New("control: invalid evaluator result JSON")
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		if result.DatasetItemID != "" {
			var currentRevision int
			if err := tx.QueryRowContext(ctx, `SELECT revision FROM control.datasets
				WHERE tenant_id = $1 AND id = $2`, tenant, result.DatasetID).Scan(&currentRevision); err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					return ErrNotFound
				}
				return err
			}
			if result.DatasetRevision != currentRevision {
				return ErrStale
			}
			var exists bool
			if err := tx.QueryRowContext(ctx, `SELECT EXISTS (
				SELECT 1 FROM control.dataset_items
				WHERE tenant_id = $1 AND dataset_id = $2 AND trace_id = $3
			)`, tenant, result.DatasetID, result.DatasetItemID).Scan(&exists); err != nil {
				return err
			}
			if !exists {
				return ErrNotFound
			}
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO control.evaluator_results
			(result_id, tenant_id, evaluator_id, evaluator_version, dataset_id, dataset_revision,
			 dimension, dataset_item_id, trace_id, agent, version, passed, score, evidence_sha256, digest, envelope)
			VALUES ($1, $2, $3, $4, NULLIF($5, ''), NULLIF($6, 0), NULLIF($7, ''), NULLIF($8, ''),
				$9, NULLIF($10, ''), NULLIF($11, ''), $12, $13, $14, $15, $16::jsonb)
			ON CONFLICT (result_id) DO NOTHING`,
			result.ResultID, tenant, result.EvaluatorID, result.EvaluatorVer,
			result.DatasetID, result.DatasetRevision, result.Dimension,
			result.DatasetItemID, result.TraceID, result.Agent, result.Version,
			result.Passed, result.Score, result.EvidenceSHA256, digest,
			[]byte(envelope)); err != nil {
			return err
		}
		var scanErr error
		out, scanErr = scanEvaluatorResult(tx.QueryRowContext(ctx, `SELECT `+evaluatorResultCols+`
			FROM control.evaluator_results WHERE result_id = $1`, result.ResultID))
		if scanErr != nil {
			return scanErr
		}
		if out.Digest != digest {
			return ErrImmutable
		}
		return nil
	})
	return out, err
}

// GetEvaluatorResult returns one result for the authenticated tenant.
func (s *Store) GetEvaluatorResult(ctx context.Context, tenant, id string) (out EvaluatorResultRecord, err error) {
	if !evaluatorResultIDRe.MatchString(id) {
		return out, errors.New("control: invalid evaluator result ID")
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		out, err = scanEvaluatorResult(tx.QueryRowContext(ctx, `SELECT `+evaluatorResultCols+`
			FROM control.evaluator_results WHERE result_id = $1`, id))
		return err
	})
	return out, err
}
