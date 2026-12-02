package control

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/dataplane"
)

// DataPlaneRecord is the control-plane view of a deployment profile. It
// contains routing and health metadata only; trace payloads never belong here.
type DataPlaneRecord struct {
	TenantID        string            `json:"-"`
	DataPlaneID     string            `json:"data_plane_id"`
	Schema          string            `json:"schema"`
	Profile         dataplane.Profile `json:"profile"`
	Region          string            `json:"region,omitempty"`
	IngestEndpoint  string            `json:"ingest_endpoint,omitempty"`
	RetentionDays   int               `json:"retention_days"`
	RegisteredAt    time.Time         `json:"registered_at"`
	ContractVersion string            `json:"contract_version"`
	Health          dataplane.Health  `json:"health"`
	CreatedBy       string            `json:"created_by,omitempty"`
	CreatedAt       time.Time         `json:"created_at"`
	UpdatedAt       time.Time         `json:"updated_at"`
	Assigned        bool              `json:"assigned"`
}

const dataPlaneColumns = `d.tenant_id, d.data_plane_id, d.profile, d.region, d.ingest_endpoint,
	d.contract_version, d.retention_days, d.registered_at, d.health_state, d.checked_at, d.last_accepted_at,
	d.queue_lag_seconds, d.failure_class, d.created_by, d.created_at, d.updated_at,
	(a.data_plane_id IS NOT NULL)`

const dataPlaneFrom = `FROM control.data_planes d
	LEFT JOIN control.tenant_data_plane_assignments a
		ON a.tenant_id = d.tenant_id AND a.data_plane_id = d.data_plane_id`

func scanDataPlane(sc interface{ Scan(...any) error }) (DataPlaneRecord, error) {
	var out DataPlaneRecord
	var profile, state, failureClass string
	var checkedAt, acceptedAt sql.NullTime
	err := sc.Scan(
		&out.TenantID, &out.DataPlaneID, &profile, &out.Region, &out.IngestEndpoint,
		&out.ContractVersion, &out.RetentionDays, &out.RegisteredAt, &state, &checkedAt, &acceptedAt,
		&out.Health.QueueLagSeconds, &failureClass, &out.CreatedBy, &out.CreatedAt, &out.UpdatedAt,
		&out.Assigned,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return out, ErrNotFound
	}
	if err != nil {
		return out, err
	}
	out.Schema = dataplane.ProfileSchemaV1
	out.Profile = dataplane.Profile(profile)
	out.RegisteredAt = out.RegisteredAt.UTC()
	out.CreatedAt = out.CreatedAt.UTC()
	out.UpdatedAt = out.UpdatedAt.UTC()
	out.Health = dataplane.Health{
		Schema:          dataplane.ProfileSchemaV1,
		DataPlaneID:     out.DataPlaneID,
		Profile:         out.Profile,
		State:           state,
		CheckedAt:       nullUTC(checkedAt),
		LastAcceptedAt:  nullUTC(acceptedAt),
		QueueLagSeconds: out.Health.QueueLagSeconds,
		ContractVersion: out.ContractVersion,
		FailureClass:    failureClass,
	}
	return out, nil
}

func nullUTC(v sql.NullTime) time.Time {
	if !v.Valid {
		return time.Time{}
	}
	return v.Time.UTC()
}

// ListDataPlanes returns deployment profiles for the authenticated tenant.
func (s *Store) ListDataPlanes(ctx context.Context, tenant string) ([]DataPlaneRecord, error) {
	out := []DataPlaneRecord{}
	err := s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT `+dataPlaneColumns+`
			`+dataPlaneFrom+` WHERE d.tenant_id = $1
			ORDER BY d.updated_at DESC, d.data_plane_id`, tenant)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			record, err := scanDataPlane(rows)
			if err != nil {
				return err
			}
			out = append(out, record)
		}
		return rows.Err()
	})
	return out, err
}

// RegisterDataPlane creates or refreshes an idempotent tenant-scoped profile.
func (s *Store) RegisterDataPlane(ctx context.Context, tenant, userID string, in dataplane.Registration) (out DataPlaneRecord, err error) {
	if in.TenantID != "" && in.TenantID != tenant {
		return out, errors.New("control: registration tenant does not match authenticated tenant")
	}
	in.TenantID = tenant
	if err := in.Validate(); err != nil {
		return out, err
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `INSERT INTO control.data_planes
			(tenant_id, data_plane_id, profile, region, ingest_endpoint, contract_version, retention_days, registered_at, created_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
			ON CONFLICT (tenant_id, data_plane_id) DO UPDATE SET
				profile = EXCLUDED.profile,
				region = EXCLUDED.region,
				ingest_endpoint = EXCLUDED.ingest_endpoint,
				contract_version = EXCLUDED.contract_version,
				retention_days = EXCLUDED.retention_days,
				registered_at = EXCLUDED.registered_at,
				updated_at = now()`,
			tenant, in.DataPlaneID, in.Profile, strings.TrimSpace(in.Region),
			strings.TrimSpace(in.IngestEndpoint), in.ContractVersion, in.EffectiveRetentionDays(), in.RegisteredAt.UTC(), userID)
		if err != nil {
			return err
		}
		out, err = scanDataPlane(tx.QueryRowContext(ctx, `SELECT `+dataPlaneColumns+`
			`+dataPlaneFrom+` WHERE d.tenant_id = $1 AND d.data_plane_id = $2`, tenant, in.DataPlaneID))
		return err
	})
	return out, err
}

// UpdateDataPlaneHealth stores a payload-free liveness/readiness signal.
func (s *Store) UpdateDataPlaneHealth(ctx context.Context, tenant string, in dataplane.Health) (out DataPlaneRecord, err error) {
	if err := in.Validate(); err != nil {
		return out, err
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, `UPDATE control.data_planes
			SET health_state = $1, checked_at = $2, last_accepted_at = NULLIF($3, '0001-01-01T00:00:00Z')::timestamptz,
				queue_lag_seconds = $4, failure_class = $5, updated_at = now()
			WHERE tenant_id = $6 AND data_plane_id = $7 AND profile = $8 AND contract_version = $9`,
			in.State, in.CheckedAt.UTC(), in.LastAcceptedAt.UTC().Format(time.RFC3339Nano),
			in.QueueLagSeconds, in.FailureClass, tenant, in.DataPlaneID, in.Profile, in.ContractVersion)
		if err != nil {
			return err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return err
		}
		if n == 0 {
			var exists int
			err := tx.QueryRowContext(ctx, `SELECT 1 FROM control.data_planes
				WHERE tenant_id = $1 AND data_plane_id = $2`, tenant, in.DataPlaneID).Scan(&exists)
			if errors.Is(err, sql.ErrNoRows) {
				return ErrNotFound
			}
			if err != nil {
				return err
			}
			return ErrImmutable
		}
		out, err = scanDataPlane(tx.QueryRowContext(ctx, `SELECT `+dataPlaneColumns+`
			`+dataPlaneFrom+` WHERE d.tenant_id = $1 AND d.data_plane_id = $2`, tenant, in.DataPlaneID))
		return err
	})
	return out, err
}

// AssignDataPlane selects the tenant's active destination for new ingest.
// Assignment is intentionally separate from registration so operators can
// register a profile before routing traffic to it.
func (s *Store) AssignDataPlane(ctx context.Context, tenant, userID, dataPlaneID string) (out DataPlaneRecord, err error) {
	if strings.TrimSpace(dataPlaneID) == "" {
		return out, errors.New("control: data-plane ID is required")
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		var exists int
		if err := tx.QueryRowContext(ctx, `SELECT 1 FROM control.data_planes
			WHERE tenant_id = $1 AND data_plane_id = $2`, tenant, dataPlaneID).Scan(&exists); errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `INSERT INTO control.tenant_data_plane_assignments
			(tenant_id, data_plane_id, assigned_by)
			VALUES ($1, $2, $3)
			ON CONFLICT (tenant_id) DO UPDATE SET
				data_plane_id = EXCLUDED.data_plane_id,
				assigned_at = now(),
				assigned_by = EXCLUDED.assigned_by`,
			tenant, dataPlaneID, userID)
		if err != nil {
			return err
		}
		out, err = scanDataPlane(tx.QueryRowContext(ctx, `SELECT `+dataPlaneColumns+`
			`+dataPlaneFrom+` WHERE d.tenant_id = $1 AND d.data_plane_id = $2`, tenant, dataPlaneID))
		return err
	})
	return out, err
}
