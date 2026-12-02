package control

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

type ReviewCase struct {
	ID             string     `json:"id"`
	TraceID        string     `json:"trace_id"`
	Source         string     `json:"source"`
	Status         string     `json:"status"`
	Label          string     `json:"label"`
	Comment        string     `json:"comment"`
	OutcomeSuccess *bool      `json:"outcome_success,omitempty"`
	ReviewedBy     string     `json:"reviewed_by,omitempty"`
	CreatedAt      time.Time  `json:"created_at"`
	ReviewedAt     *time.Time `json:"reviewed_at,omitempty"`
}

type ReviewDecision struct {
	ID             string    `json:"id"`
	CaseID         string    `json:"case_id"`
	PreviousStatus string    `json:"previous_status"`
	Decision       string    `json:"decision"`
	Label          string    `json:"label"`
	Comment        string    `json:"comment"`
	OutcomeSuccess *bool     `json:"outcome_success,omitempty"`
	ReviewerID     string    `json:"reviewer_id,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
}

type ReviewStats struct {
	Total         int     `json:"total"`
	Open          int     `json:"open"`
	Accepted      int     `json:"accepted"`
	Rejected      int     `json:"rejected"`
	Uncertain     int     `json:"uncertain"`
	Reviewed      int     `json:"reviewed"`
	ReviewerCount int     `json:"reviewer_count"`
	AgreementRate float64 `json:"agreement_rate"`
}

func validateReviewStatus(status string) error {
	switch status {
	case "open", "accepted", "rejected", "uncertain":
		return nil
	default:
		return errors.New("review status must be open, accepted, rejected or uncertain")
	}
}

func validateReviewText(v string, max int) (string, error) {
	v = strings.Join(strings.Fields(v), " ")
	if len(v) > max {
		return "", errors.New("review text is too long")
	}
	return v, nil
}

// EnsureReviewCase makes one candidate visible in the review queue.
func (s *Store) EnsureReviewCase(ctx context.Context, tenant, userID, traceID, source string) (out ReviewCase, err error) {
	if len(traceID) != 32 || len(source) == 0 {
		return out, errors.New("invalid review case")
	}
	source, err = validateReviewText(source, 200)
	if err != nil {
		return out, err
	}
	id, err := newID("rc_")
	if err != nil {
		return out, err
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		return tx.QueryRowContext(ctx, `INSERT INTO control.review_cases
			(id, tenant_id, trace_id, source, created_by)
			VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (tenant_id, trace_id, source) DO UPDATE SET source = EXCLUDED.source
			RETURNING id, trace_id, source, status, label, comment, outcome_success, created_at, reviewed_at`,
			id, tenant, traceID, source, optUser(userID)).Scan(
			&out.ID, &out.TraceID, &out.Source, &out.Status, &out.Label, &out.Comment,
			&out.OutcomeSuccess, &out.CreatedAt, &out.ReviewedAt)
	})
	out.CreatedAt = out.CreatedAt.UTC()
	return out, err
}

func (s *Store) ListReviewCases(ctx context.Context, tenant, status string, limit int) (out []ReviewCase, err error) {
	if err := validateReviewStatus(status); status != "" && err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	out = []ReviewCase{}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT id, trace_id, source, status, label, comment,
			outcome_success, COALESCE(reviewed_by, ''), created_at, reviewed_at FROM control.review_cases
			WHERE tenant_id = $1 AND ($2 = '' OR status = $2)
			ORDER BY created_at DESC, id DESC LIMIT $3`, tenant, status, limit)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var c ReviewCase
			if err := rows.Scan(&c.ID, &c.TraceID, &c.Source, &c.Status, &c.Label, &c.Comment,
				&c.OutcomeSuccess, &c.ReviewedBy, &c.CreatedAt, &c.ReviewedAt); err != nil {
				return err
			}
			c.CreatedAt = c.CreatedAt.UTC()
			out = append(out, c)
		}
		return rows.Err()
	})
	return out, err
}

func (s *Store) DecideReviewCase(ctx context.Context, tenant, userID, id, decision, label, comment string, outcomeSuccess *bool) (ReviewCase, ReviewDecision, error) {
	if err := validateReviewStatus(decision); err != nil || decision == "open" {
		return ReviewCase{}, ReviewDecision{}, errors.New("decision must be accepted, rejected or uncertain")
	}
	var out ReviewCase
	var audit ReviewDecision
	label, err := validateReviewText(label, 120)
	if err != nil {
		return out, audit, err
	}
	comment, err = validateReviewText(comment, 1000)
	if err != nil {
		return out, audit, err
	}
	auditID, err := newID("rd_")
	if err != nil {
		return out, audit, err
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		var previous string
		if err := tx.QueryRowContext(ctx, `SELECT status FROM control.review_cases WHERE id = $1`, id).Scan(&previous); errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return err
		}
		if err := tx.QueryRowContext(ctx, `UPDATE control.review_cases SET status = $2, label = $3,
			comment = $4, outcome_success = $5, reviewed_by = $6, reviewed_at = now()
			WHERE id = $1
			RETURNING id, trace_id, source, status, label, comment, outcome_success, COALESCE(reviewed_by, ''), created_at, reviewed_at`,
			id, decision, label, comment, outcomeSuccess, optUser(userID)).Scan(
			&out.ID, &out.TraceID, &out.Source, &out.Status, &out.Label, &out.Comment,
			&out.OutcomeSuccess, &out.ReviewedBy, &out.CreatedAt, &out.ReviewedAt); err != nil {
			return err
		}
		if err := tx.QueryRowContext(ctx, `INSERT INTO control.review_case_decisions
			(id, tenant_id, case_id, previous_status, decision, label, comment, outcome_success, reviewer_id)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
			RETURNING created_at`, auditID, tenant, id, previous, decision, label, comment, outcomeSuccess, optUser(userID)).Scan(&audit.CreatedAt); err != nil {
			return err
		}
		audit = ReviewDecision{ID: auditID, CaseID: id, PreviousStatus: previous, Decision: decision, Label: label, Comment: comment, OutcomeSuccess: outcomeSuccess, ReviewerID: userID, CreatedAt: audit.CreatedAt.UTC()}
		out.CreatedAt = out.CreatedAt.UTC()
		return nil
	})
	return out, audit, err
}

// ListReviewDecisions returns the append-only adjudication history for one
// case, newest first.
func (s *Store) ListReviewDecisions(ctx context.Context, tenant, caseID string, limit int) (out []ReviewDecision, err error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	out = []ReviewDecision{}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT id, case_id, previous_status, decision, label, comment,
			outcome_success, COALESCE(reviewer_id, ''), created_at
			FROM control.review_case_decisions WHERE case_id = $1
			ORDER BY created_at DESC, id DESC LIMIT $2`, caseID, limit)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var d ReviewDecision
			if err := rows.Scan(&d.ID, &d.CaseID, &d.PreviousStatus, &d.Decision, &d.Label, &d.Comment,
				&d.OutcomeSuccess, &d.ReviewerID, &d.CreatedAt); err != nil {
				return err
			}
			d.CreatedAt = d.CreatedAt.UTC()
			out = append(out, d)
		}
		return rows.Err()
	})
	return out, err
}

// ReviewStats summarizes queue state and agreement for cases reviewed by more
// than one distinct decision.
func (s *Store) ReviewStats(ctx context.Context, tenant string) (out ReviewStats, err error) {
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		if err := tx.QueryRowContext(ctx, `SELECT count(*),
			count(*) FILTER (WHERE status = 'open'),
			count(*) FILTER (WHERE status = 'accepted'),
			count(*) FILTER (WHERE status = 'rejected'),
			count(*) FILTER (WHERE status = 'uncertain'),
			count(*) FILTER (WHERE status <> 'open')
			FROM control.review_cases`).Scan(&out.Total, &out.Open, &out.Accepted, &out.Rejected, &out.Uncertain, &out.Reviewed); err != nil {
			return err
		}
		if err := tx.QueryRowContext(ctx, `SELECT count(DISTINCT reviewer_id)
			FROM control.review_case_decisions WHERE reviewer_id IS NOT NULL`).Scan(&out.ReviewerCount); err != nil {
			return err
		}
		var eligible, agreed int
		if err := tx.QueryRowContext(ctx, `SELECT count(*), count(*) FILTER (WHERE decisions = 1)
			FROM (SELECT case_id, count(DISTINCT decision) AS decisions
				FROM control.review_case_decisions GROUP BY case_id HAVING count(*) > 1) q`).Scan(&eligible, &agreed); err != nil {
			return err
		}
		if eligible > 0 {
			out.AgreementRate = float64(agreed) / float64(eligible)
		}
		return nil
	})
	return out, err
}
