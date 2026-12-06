package control

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

const maxReleasePolicies = 100

// ReleasePolicy is an immutable, tenant-scoped version of a proof policy.
// Rules use the versioned bindle.proof-policy JSON contract without importing
// the proof package into control (which would create a package cycle).
type ReleasePolicy struct {
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	Version     int             `json:"version"`
	Schema      string          `json:"schema"`
	Description string          `json:"description,omitempty"`
	Rules       json.RawMessage `json:"rules"`
	Owner       string          `json:"owner"`
	ExpiresAt   *time.Time      `json:"expires_at,omitempty"`
	CreatedBy   string          `json:"created_by,omitempty"`
	CreatedAt   time.Time       `json:"created_at"`
}

// ReleasePolicyException is an append-only, explicitly approved temporary
// exception to one policy version.
type ReleasePolicyException struct {
	ID         string    `json:"id"`
	PolicyID   string    `json:"policy_id"`
	Scope      string    `json:"scope"`
	Reason     string    `json:"reason"`
	ExpiresAt  time.Time `json:"expires_at"`
	ApprovedBy string    `json:"approved_by"`
	CreatedBy  string    `json:"created_by,omitempty"`
	CreatedAt  time.Time `json:"created_at"`
}

const releasePolicyCols = `id, name, version, schema, description, rules, owner, expires_at, created_by, created_at`
const releasePolicyExceptionCols = `id, policy_id, scope, reason, expires_at, approved_by, created_by, created_at`

func scanReleasePolicy(sc interface{ Scan(...any) error }) (ReleasePolicy, error) {
	var out ReleasePolicy
	var raw []byte
	err := sc.Scan(&out.ID, &out.Name, &out.Version, &out.Schema, &out.Description, &raw, &out.Owner, &out.ExpiresAt, &out.CreatedBy, &out.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return out, ErrNotFound
	}
	if err != nil {
		return out, err
	}
	out.Rules = append(json.RawMessage(nil), raw...)
	out.CreatedAt = out.CreatedAt.UTC()
	if out.ExpiresAt != nil {
		t := out.ExpiresAt.UTC()
		out.ExpiresAt = &t
	}
	return out, nil
}

func scanReleasePolicyException(sc interface{ Scan(...any) error }) (ReleasePolicyException, error) {
	var out ReleasePolicyException
	err := sc.Scan(&out.ID, &out.PolicyID, &out.Scope, &out.Reason, &out.ExpiresAt, &out.ApprovedBy, &out.CreatedBy, &out.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return out, ErrNotFound
	}
	out.ExpiresAt = out.ExpiresAt.UTC()
	out.CreatedAt = out.CreatedAt.UTC()
	return out, err
}

// ListReleasePolicies returns all immutable versions, newest first per name.
func (s *Store) ListReleasePolicies(ctx context.Context, tenant string) (out []ReleasePolicy, err error) {
	out = []ReleasePolicy{}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT `+releasePolicyCols+`
			FROM control.release_policies ORDER BY name, version DESC, id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			p, err := scanReleasePolicy(rows)
			if err != nil {
				return err
			}
			out = append(out, p)
		}
		return rows.Err()
	})
	return out, err
}

// CreateReleasePolicy adds a new immutable policy version.
func (s *Store) CreateReleasePolicy(ctx context.Context, tenant, userID string, p ReleasePolicy) (out ReleasePolicy, err error) {
	if p.Name == "" || p.Version < 1 || p.Schema == "" || p.Owner == "" || !json.Valid(p.Rules) ||
		(p.ExpiresAt != nil && !p.ExpiresAt.After(time.Now().UTC())) {
		return out, errors.New("control: invalid release policy")
	}
	id, err := newID("pol_")
	if err != nil {
		return out, err
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		var n int
		if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM control.release_policies`).Scan(&n); err != nil {
			return err
		}
		if n >= maxReleasePolicies {
			return errors.New("control: release policy limit reached")
		}
		out, err = scanReleasePolicy(tx.QueryRowContext(ctx, `INSERT INTO control.release_policies
			(id, tenant_id, name, version, schema, description, rules, owner, expires_at, created_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)
			RETURNING `+releasePolicyCols, id, tenant, p.Name, p.Version, p.Schema, p.Description, []byte(p.Rules), p.Owner, p.ExpiresAt, optUser(userID)))
		return dupe(err)
	})
	return out, err
}

// GetReleasePolicy returns one policy version for the tenant.
func (s *Store) GetReleasePolicy(ctx context.Context, tenant, id string) (out ReleasePolicy, err error) {
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		out, err = scanReleasePolicy(tx.QueryRowContext(ctx, `SELECT `+releasePolicyCols+`
			FROM control.release_policies WHERE id = $1`, id))
		return err
	})
	return out, err
}

// ListReleasePolicyExceptions returns append-only exceptions for one policy.
func (s *Store) ListReleasePolicyExceptions(ctx context.Context, tenant, policyID string) (out []ReleasePolicyException, err error) {
	out = []ReleasePolicyException{}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT `+releasePolicyExceptionCols+`
			FROM control.release_policy_exceptions WHERE policy_id = $1
			ORDER BY created_at DESC, id`, policyID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			exception, err := scanReleasePolicyException(rows)
			if err != nil {
				return err
			}
			out = append(out, exception)
		}
		return rows.Err()
	})
	return out, err
}

// AddReleasePolicyException records an explicit temporary exception.
func (s *Store) AddReleasePolicyException(ctx context.Context, tenant, userID, policyID, scope, reason string, expiresAt time.Time) (out ReleasePolicyException, err error) {
	id, err := newID("pex_")
	if err != nil {
		return out, err
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		policy, err := scanReleasePolicy(tx.QueryRowContext(ctx, `SELECT `+releasePolicyCols+`
			FROM control.release_policies WHERE id = $1`, policyID))
		if err != nil {
			return err
		}
		now := time.Now().UTC()
		if !expiresAt.After(now) {
			return errors.New("control: exception must expire in the future")
		}
		if policy.ExpiresAt != nil {
			if !policy.ExpiresAt.After(now) {
				return errors.New("control: release policy expired")
			}
			if expiresAt.After(*policy.ExpiresAt) {
				return errors.New("control: exception expires after release policy")
			}
		}
		out, err = scanReleasePolicyException(tx.QueryRowContext(ctx, `INSERT INTO control.release_policy_exceptions
			(id, tenant_id, policy_id, scope, reason, expires_at, approved_by, created_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
			RETURNING `+releasePolicyExceptionCols, id, tenant, policyID, scope, reason, expiresAt, userID))
		return err
	})
	return out, err
}
