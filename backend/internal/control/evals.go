package control

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/bindle-ai/bindle/backend/internal/evals"
	"github.com/lib/pq"
)

// ErrDuplicate means a name is already used in the tenant.
var ErrDuplicate = errors.New("control: name already used")

const (
	MaxDatasetItems = 500
	maxItemText     = 64 << 10
	maxFailures     = 500
	maxSourceLen    = 200
)

const scorerCols = `id, name, kind, agent, value, number, case_sensitive, enabled, created_at`

func scanScorer(sc interface{ Scan(...any) error }) (evals.Scorer, error) {
	var s evals.Scorer
	err := sc.Scan(&s.ID, &s.Name, &s.Kind, &s.Agent, &s.Value, &s.Number, &s.CaseSensitive, &s.Enabled, &s.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return s, ErrNotFound
	}
	s.CreatedAt = s.CreatedAt.UTC()
	return s, err
}

func dupe(err error) error {
	var pe *pq.Error
	if errors.As(err, &pe) && pe.Code == "23505" {
		return ErrDuplicate
	}
	return err
}

func optUser(userID string) any {
	if userID == "" {
		return nil
	}
	return userID
}

// ListScorers returns the tenant's checks, oldest first.
func (s *Store) ListScorers(ctx context.Context, tenant string) (out []evals.Scorer, err error) {
	out = []evals.Scorer{}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT `+scorerCols+` FROM control.scorers ORDER BY created_at, id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			sc, err := scanScorer(rows)
			if err != nil {
				return err
			}
			out = append(out, sc)
		}
		return rows.Err()
	})
	return out, err
}

// CreateScorer validates and adds a check.
func (s *Store) CreateScorer(ctx context.Context, tenant, userID string, sc evals.Scorer) (out evals.Scorer, err error) {
	if err := evals.Validate(sc); err != nil {
		return out, err
	}
	id, err := newID("sc_")
	if err != nil {
		return out, err
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		var n int
		if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM control.scorers`).Scan(&n); err != nil {
			return err
		}
		if n >= evals.MaxScorers {
			return evals.Invalid("at most %d checks", evals.MaxScorers)
		}
		out, err = scanScorer(tx.QueryRowContext(ctx, `INSERT INTO control.scorers (id, tenant_id, name, kind, agent, value, number, case_sensitive, enabled, created_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING `+scorerCols,
			id, tenant, sc.Name, sc.Kind, sc.Agent, sc.Value, sc.Number, sc.CaseSensitive, sc.Enabled, optUser(userID)))
		return dupe(err)
	})
	return out, err
}

// UpdateScorer changes a check (its kind is fixed).
func (s *Store) UpdateScorer(ctx context.Context, tenant, id string, sc evals.Scorer) (out evals.Scorer, err error) {
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		cur, err := scanScorer(tx.QueryRowContext(ctx, `SELECT `+scorerCols+` FROM control.scorers WHERE id = $1`, id))
		if err != nil {
			return err
		}
		sc.ID, sc.Kind = cur.ID, cur.Kind
		if err := evals.Validate(sc); err != nil {
			return err
		}
		out, err = scanScorer(tx.QueryRowContext(ctx, `UPDATE control.scorers SET name = $2, agent = $3, value = $4, number = $5, case_sensitive = $6, enabled = $7
			WHERE id = $1 RETURNING `+scorerCols, id, sc.Name, sc.Agent, sc.Value, sc.Number, sc.CaseSensitive, sc.Enabled))
		return dupe(err)
	})
	return out, err
}

// DeleteScorer removes a check. Past results keep its name.
func (s *Store) DeleteScorer(ctx context.Context, tenant, id string) error {
	return s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		return oneRow(tx.ExecContext(ctx, `DELETE FROM control.scorers WHERE id = $1`, id))
	})
}

// Dataset is a named set of runs.
type Dataset struct {
	ID               string    `json:"id"`
	Name             string    `json:"name"`
	Description      string    `json:"description"`
	Status           string    `json:"status"`
	SourceIncidentID string    `json:"source_incident_id,omitempty"`
	SourceLabel      string    `json:"source_label,omitempty"`
	Revision         int       `json:"revision"`
	Items            int       `json:"items"`
	CreatedAt        time.Time `json:"created_at"`
	LastEval         *EvalRun  `json:"last_eval,omitempty"`
}

// EvalRun is one run of the checks over a dataset.
type EvalRun struct {
	ID        string        `json:"id"`
	DatasetID string        `json:"dataset_id"`
	Items     int           `json:"items"`
	Tallies   []evals.Tally `json:"tallies"`
	Failures  []Failure     `json:"failures"`
	CreatedAt time.Time     `json:"created_at"`
}

// ExperimentMetrics is the immutable metric snapshot for one version in an
// experiment. Checks are the deterministic results over the selected dataset
// items; cost and duration are derived from the preserved run facts.
type ExperimentMetrics struct {
	Version               string        `json:"version"`
	Runs                  int           `json:"runs"`
	Graded                int           `json:"graded"`
	PassRate              float64       `json:"pass_rate"`
	FailureRate           float64       `json:"failure_rate"`
	CostPerRun            float64       `json:"cost_per_run"`
	CostKnown             bool          `json:"cost_known"`
	DurationMs            float64       `json:"duration_ms"`
	Checks                []evals.Tally `json:"checks"`
	CustomerScores        int           `json:"customer_scores"`
	CustomerScorePassRate float64       `json:"customer_score_pass_rate"`
	OutcomeRuns           int           `json:"outcome_runs"`
	OutcomeSuccessRate    float64       `json:"outcome_success_rate"`
	ContractDriftRuns     int           `json:"contract_drift_runs"`
}

// ExperimentApproval is an append-only human release decision attached to an
// experiment's immutable evidence hash.
type ExperimentApproval struct {
	ID             string    `json:"id"`
	ExperimentID   string    `json:"experiment_id"`
	Decision       string    `json:"decision"`
	Comment        string    `json:"comment"`
	EvidenceSHA256 string    `json:"evidence_sha256"`
	ApprovedBy     string    `json:"approved_by,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
}

// Experiment is a reproducible baseline/candidate comparison and its
// deterministic release decision.
type Experiment struct {
	ID                  string              `json:"id"`
	DatasetID           string              `json:"dataset_id"`
	DatasetRevision     int                 `json:"dataset_revision"`
	BaselineVersion     string              `json:"baseline_version"`
	CandidateVersion    string              `json:"candidate_version"`
	Decision            string              `json:"decision"`
	Reason              string              `json:"reason"`
	MaxPassRateDrop     float64             `json:"max_pass_rate_drop"`
	MaxCostIncrease     float64             `json:"max_cost_increase"`
	MaxDurationIncrease float64             `json:"max_duration_increase"`
	Baseline            ExperimentMetrics   `json:"baseline"`
	Candidate           ExperimentMetrics   `json:"candidate"`
	EvidenceSHA256      string              `json:"evidence_sha256"`
	Approval            *ExperimentApproval `json:"approval,omitempty"`
	CreatedAt           time.Time           `json:"created_at"`
}

func decodeExperimentMetrics(raw []byte, out *ExperimentMetrics) error {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || bytes.Equal(raw, []byte("null")) {
		*out = ExperimentMetrics{}
		return nil
	}
	return json.Unmarshal(raw, out)
}

// Failure is one failed check on one dataset item.
type Failure struct {
	TraceID  string `json:"trace_id"`
	ScorerID string `json:"scorer_id"`
	Scorer   string `json:"scorer"`
	Detail   string `json:"detail"`
}

func cleanText(name string, max int) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" || len(name) > max || !utf8.ValidString(name) || strings.ContainsAny(name, "\x00\r\n") {
		return "", evals.Invalid("name must be 1-%d characters on one line", max)
	}
	return name, nil
}

// CreateDataset adds an empty dataset.
func (s *Store) CreateDataset(ctx context.Context, tenant, userID, name, description string) (out Dataset, err error) {
	if name, err = cleanText(name, 80); err != nil {
		return out, err
	}
	if len(description) > 500 {
		return out, evals.Invalid("description is longer than 500 characters")
	}
	id, err := newID("ds_")
	if err != nil {
		return out, err
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		err := tx.QueryRowContext(ctx, `INSERT INTO control.datasets (id, tenant_id, name, description, created_by) VALUES ($1, $2, $3, $4, $5)
			RETURNING id, name, description, status, source_incident_id, source_label, revision, created_at`, id, tenant, name, strings.TrimSpace(description), optUser(userID)).
			Scan(&out.ID, &out.Name, &out.Description, &out.Status, &out.SourceIncidentID, &out.SourceLabel, &out.Revision, &out.CreatedAt)
		return dupe(err)
	})
	out.CreatedAt = out.CreatedAt.UTC()
	return out, err
}

func validateDatasetStatus(status string) error {
	switch status {
	case "collecting", "ready", "baseline", "archived":
		return nil
	default:
		return evals.Invalid("status must be collecting, ready, baseline or archived")
	}
}

// SetDatasetStatus changes the lifecycle state without changing its evidence.
func (s *Store) SetDatasetStatus(ctx context.Context, tenant, id, status string) (out Dataset, err error) {
	if err := validateDatasetStatus(status); err != nil {
		return out, err
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		err := tx.QueryRowContext(ctx, `UPDATE control.datasets SET status = $2
			WHERE id = $1
			RETURNING id, name, description, status, source_incident_id, source_label, revision, created_at`,
			id, status).Scan(&out.ID, &out.Name, &out.Description, &out.Status, &out.SourceIncidentID, &out.SourceLabel, &out.Revision, &out.CreatedAt)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	out.CreatedAt = out.CreatedAt.UTC()
	return out, err
}

// SetDatasetProvenance attaches an existing incident as the dataset's source.
func (s *Store) SetDatasetProvenance(ctx context.Context, tenant, id, incidentID, label string) (out Dataset, err error) {
	if len(incidentID) > 80 {
		return out, evals.Invalid("invalid source incident")
	}
	if label = clipSource(label); label == "" {
		label = "production incident"
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		var exists bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM control.alert_incidents WHERE tenant_id = $1 AND id = $2)`, tenant, incidentID).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return ErrNotFound
		}
		err := tx.QueryRowContext(ctx, `UPDATE control.datasets SET source_incident_id = $2, source_label = $3
			WHERE id = $1
			RETURNING id, name, description, status, source_incident_id, source_label, revision, created_at`,
			id, incidentID, label).Scan(&out.ID, &out.Name, &out.Description, &out.Status, &out.SourceIncidentID, &out.SourceLabel, &out.Revision, &out.CreatedAt)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	out.CreatedAt = out.CreatedAt.UTC()
	return out, err
}

// CreateDatasetFromIncident creates a dataset and preserves its source
// incident on both the dataset and every copied item.
func (s *Store) CreateDatasetFromIncident(ctx context.Context, tenant, userID, name, description, incidentID, label string, runs []evals.Run) (Dataset, int, error) {
	d, err := s.CreateDataset(ctx, tenant, userID, name, description)
	if err != nil {
		return Dataset{}, 0, err
	}
	if _, err := s.SetDatasetProvenance(ctx, tenant, d.ID, incidentID, label); err != nil {
		return Dataset{}, 0, err
	}
	for i := range runs {
		runs[i].Source = label
		runs[i].SourceIncidentID = incidentID
	}
	added, err := s.AddDatasetItems(ctx, tenant, d.ID, runs)
	if err != nil {
		return Dataset{}, added, err
	}
	final, _, err := s.GetDataset(ctx, tenant, d.ID)
	if err != nil {
		return Dataset{}, added, err
	}
	return final, added, nil
}

// ListDatasets returns datasets with item counts and their latest eval.
func (s *Store) ListDatasets(ctx context.Context, tenant string) (out []Dataset, err error) {
	out = []Dataset{}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT d.id, d.name, d.description, d.status, d.source_incident_id, d.source_label, d.revision, d.created_at,
				(SELECT count(*) FROM control.dataset_items i WHERE i.dataset_id = d.id),
				e.id, e.items, e.tallies, e.created_at
			FROM control.datasets d
			LEFT JOIN LATERAL (SELECT id, items, tallies, created_at FROM control.eval_runs r WHERE r.dataset_id = d.id ORDER BY created_at DESC LIMIT 1) e ON true
			ORDER BY d.created_at DESC`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var d Dataset
			var eid sql.NullString
			var eitems sql.NullInt64
			var etallies []byte
			var eat sql.NullTime
			if err := rows.Scan(&d.ID, &d.Name, &d.Description, &d.Status, &d.SourceIncidentID, &d.SourceLabel, &d.Revision, &d.CreatedAt, &d.Items, &eid, &eitems, &etallies, &eat); err != nil {
				return err
			}
			d.CreatedAt = d.CreatedAt.UTC()
			if eid.Valid {
				e := &EvalRun{ID: eid.String, DatasetID: d.ID, Items: int(eitems.Int64), CreatedAt: eat.Time.UTC(), Failures: []Failure{}}
				if err := json.Unmarshal(etallies, &e.Tallies); err != nil {
					return err
				}
				d.LastEval = e
			}
			out = append(out, d)
		}
		return rows.Err()
	})
	return out, err
}

// GetDataset returns a dataset and its items.
func (s *Store) GetDataset(ctx context.Context, tenant, id string) (d Dataset, items []evals.Run, err error) {
	items = []evals.Run{}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		err := tx.QueryRowContext(ctx, `SELECT id, name, description, status, source_incident_id, source_label, revision, created_at FROM control.datasets WHERE id = $1`, id).
			Scan(&d.ID, &d.Name, &d.Description, &d.Status, &d.SourceIncidentID, &d.SourceLabel, &d.Revision, &d.CreatedAt)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		d.CreatedAt = d.CreatedAt.UTC()
		rows, err := tx.QueryContext(ctx, `SELECT trace_id, agent, version, input, output, tools, steps, cost_usd, cost_known, duration_ms, failed, source, source_incident_id
			FROM control.dataset_items WHERE dataset_id = $1 ORDER BY added_at, trace_id`, id)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var r evals.Run
			var tools []byte
			if err := rows.Scan(&r.TraceID, &r.Agent, &r.Version, &r.Input, &r.Output, &tools, &r.Steps, &r.CostUSD, &r.CostKnown, &r.DurationMs, &r.Failed, &r.Source, &r.SourceIncidentID); err != nil {
				return err
			}
			if err := json.Unmarshal(tools, &r.Tools); err != nil {
				return err
			}
			items = append(items, r)
		}
		d.Items = len(items)
		return rows.Err()
	})
	return d, items, err
}

func clip(s string) string {
	if len(s) <= maxItemText {
		return s
	}
	cut := maxItemText
	for cut > 0 && !utf8.RuneStart(s[cut]) {
		cut--
	}
	return s[:cut]
}

// clipSource keeps an item's source label short and on one line.
func clipSource(s string) string {
	s = strings.Join(strings.Fields(s), " ")
	if len(s) <= maxSourceLen {
		return s
	}
	cut := maxSourceLen
	for cut > 0 && !utf8.RuneStart(s[cut]) {
		cut--
	}
	return s[:cut]
}

// AddDatasetItems copies runs into a dataset; runs already in it are kept
// as they were. It returns how many were added.
func (s *Store) AddDatasetItems(ctx context.Context, tenant, id string, runs []evals.Run) (added int, err error) {
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		var n int
		err := tx.QueryRowContext(ctx, `SELECT (SELECT count(*) FROM control.dataset_items WHERE dataset_id = $1)
			FROM control.datasets WHERE id = $1`, id).Scan(&n)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		for _, r := range runs {
			if n >= MaxDatasetItems {
				return evals.Invalid("a dataset holds at most %d runs", MaxDatasetItems)
			}
			tools, _ := json.Marshal(r.Tools)
			if r.Tools == nil {
				tools = []byte("[]")
			}
			res, err := tx.ExecContext(ctx, `INSERT INTO control.dataset_items (dataset_id, tenant_id, trace_id, agent, version, input, output, tools, steps, cost_usd, cost_known, duration_ms, failed, source, source_incident_id)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) ON CONFLICT DO NOTHING`,
				id, tenant, r.TraceID, r.Agent, r.Version, clip(r.Input), clip(r.Output), tools, r.Steps, r.CostUSD, r.CostKnown, r.DurationMs, r.Failed, clipSource(r.Source), r.SourceIncidentID)
			if err != nil {
				return err
			}
			if k, _ := res.RowsAffected(); k == 1 {
				added++
				n++
			}
		}
		if added > 0 {
			if _, err := tx.ExecContext(ctx, `UPDATE control.datasets SET revision = revision + 1 WHERE id = $1`, id); err != nil {
				return err
			}
		}
		return nil
	})
	return added, err
}

// RemoveDatasetItem removes one run from a dataset.
func (s *Store) RemoveDatasetItem(ctx context.Context, tenant, id, traceID string) error {
	return s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, `DELETE FROM control.dataset_items WHERE dataset_id = $1 AND trace_id = $2`, id, traceID)
		if err != nil {
			return err
		}
		n, _ := res.RowsAffected()
		if n == 0 {
			return ErrNotFound
		}
		_, err = tx.ExecContext(ctx, `UPDATE control.datasets SET revision = revision + 1 WHERE id = $1`, id)
		return err
	})
}

// DeleteDataset removes a dataset, its items and its eval results.
func (s *Store) DeleteDataset(ctx context.Context, tenant, id string) error {
	return s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		return oneRow(tx.ExecContext(ctx, `DELETE FROM control.datasets WHERE id = $1`, id))
	})
}

// RecordEvalRun stores the results of running the checks on a dataset.
func (s *Store) RecordEvalRun(ctx context.Context, tenant, userID, datasetID string, items int, tallies []evals.Tally, failures []Failure) (out EvalRun, err error) {
	if len(failures) > maxFailures {
		failures = failures[:maxFailures]
	}
	if failures == nil {
		failures = []Failure{}
	}
	if tallies == nil {
		tallies = []evals.Tally{}
	}
	id, err := newID("ev_")
	if err != nil {
		return out, err
	}
	t, _ := json.Marshal(tallies)
	f, _ := json.Marshal(failures)
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		return tx.QueryRowContext(ctx, `INSERT INTO control.eval_runs (id, tenant_id, dataset_id, items, tallies, failures, created_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING created_at`, id, tenant, datasetID, items, t, f, optUser(userID)).Scan(&out.CreatedAt)
	})
	out = EvalRun{ID: id, DatasetID: datasetID, Items: items, Tallies: tallies, Failures: failures, CreatedAt: out.CreatedAt.UTC()}
	return out, err
}

// ListEvalRuns returns a dataset's eval runs, newest first (at most 20).
func (s *Store) ListEvalRuns(ctx context.Context, tenant, datasetID string) (out []EvalRun, err error) {
	out = []EvalRun{}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT id, items, tallies, failures, created_at FROM control.eval_runs
			WHERE dataset_id = $1 ORDER BY created_at DESC LIMIT 20`, datasetID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			e := EvalRun{DatasetID: datasetID}
			var t, f []byte
			if err := rows.Scan(&e.ID, &e.Items, &t, &f, &e.CreatedAt); err != nil {
				return err
			}
			e.CreatedAt = e.CreatedAt.UTC()
			if err := json.Unmarshal(t, &e.Tallies); err != nil {
				return err
			}
			if err := json.Unmarshal(f, &e.Failures); err != nil {
				return err
			}
			out = append(out, e)
		}
		return rows.Err()
	})
	return out, err
}

// CreateExperiment stores an already-computed deterministic comparison.
func (s *Store) CreateExperiment(ctx context.Context, tenant, userID string, exp Experiment) (out Experiment, err error) {
	if exp.DatasetID == "" || exp.BaselineVersion == "" || exp.CandidateVersion == "" || exp.BaselineVersion == exp.CandidateVersion {
		return out, evals.Invalid("dataset and two different versions are required")
	}
	if exp.DatasetRevision <= 0 {
		exp.DatasetRevision = 1
	}
	if exp.Decision != "approved" && exp.Decision != "blocked" && exp.Decision != "inconclusive" {
		return out, evals.Invalid("decision must be approved, blocked or inconclusive")
	}
	if exp.MaxPassRateDrop < 0 || exp.MaxPassRateDrop > 1 || exp.MaxCostIncrease < 0 || exp.MaxCostIncrease > 10 || exp.MaxDurationIncrease < 0 || exp.MaxDurationIncrease > 10 {
		return out, evals.Invalid("tolerances are outside the supported range")
	}
	if len(exp.EvidenceSHA256) != 64 {
		return out, evals.Invalid("evidence hash is invalid")
	}
	id, err := newID("ex_")
	if err != nil {
		return out, err
	}
	baseline, err := json.Marshal(exp.Baseline)
	if err != nil {
		return out, err
	}
	candidate, err := json.Marshal(exp.Candidate)
	if err != nil {
		return out, err
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		return tx.QueryRowContext(ctx, `INSERT INTO control.experiments
			(id, tenant_id, dataset_id, dataset_revision, baseline_version, candidate_version, decision, reason,
			 max_pass_rate_drop, max_cost_increase, max_duration_increase, baseline, candidate,
			 evidence_sha256, created_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
			RETURNING created_at`,
			id, tenant, exp.DatasetID, exp.DatasetRevision, exp.BaselineVersion, exp.CandidateVersion, exp.Decision,
			exp.Reason, exp.MaxPassRateDrop, exp.MaxCostIncrease, exp.MaxDurationIncrease,
			baseline, candidate, exp.EvidenceSHA256, optUser(userID)).Scan(&exp.CreatedAt)
	})
	if err != nil {
		return out, err
	}
	exp.ID = id
	exp.CreatedAt = exp.CreatedAt.UTC()
	return exp, nil
}

// RecordExperimentApproval appends an explicit release decision. A human can
// block any comparison, but can only approve a comparison whose deterministic
// gate is already approved.
func (s *Store) RecordExperimentApproval(ctx context.Context, tenant, userID, experimentID, decision, comment string) (out ExperimentApproval, err error) {
	if decision != "approved" && decision != "blocked" {
		return out, evals.Invalid("decision must be approved or blocked")
	}
	comment = strings.Join(strings.Fields(comment), " ")
	if len(comment) > 1000 || !utf8.ValidString(comment) || strings.ContainsAny(comment, "\x00\r\n") {
		return out, evals.Invalid("comment must be at most 1000 characters on one line")
	}
	id, err := newID("ea_")
	if err != nil {
		return out, err
	}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		var autoDecision, evidence string
		if err := tx.QueryRowContext(ctx, `SELECT decision, evidence_sha256 FROM control.experiments WHERE id = $1`,
			experimentID).Scan(&autoDecision, &evidence); errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return err
		}
		if decision == "approved" && autoDecision != "approved" {
			return evals.Invalid("only an approved comparison can receive release approval")
		}
		return tx.QueryRowContext(ctx, `INSERT INTO control.experiment_approvals
			(id, tenant_id, experiment_id, decision, comment, evidence_sha256, approved_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
			RETURNING id, experiment_id, decision, comment, evidence_sha256, COALESCE(approved_by, ''), created_at`,
			id, tenant, experimentID, decision, comment, evidence, optUser(userID)).Scan(
			&out.ID, &out.ExperimentID, &out.Decision, &out.Comment, &out.EvidenceSHA256,
			&out.ApprovedBy, &out.CreatedAt)
	})
	out.CreatedAt = out.CreatedAt.UTC()
	return out, err
}

// ListExperiments returns the newest comparisons for a dataset.
func (s *Store) ListExperiments(ctx context.Context, tenant, datasetID string) (out []Experiment, err error) {
	out = []Experiment{}
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT e.id, e.dataset_id, e.dataset_revision, e.baseline_version, e.candidate_version,
			decision, reason, max_pass_rate_drop, max_cost_increase, max_duration_increase,
			baseline, candidate, evidence_sha256, e.created_at,
			a.id, a.experiment_id, a.decision, a.comment, a.evidence_sha256, COALESCE(a.approved_by, ''), a.created_at
			FROM control.experiments e
			LEFT JOIN LATERAL (SELECT id, experiment_id, decision, comment, evidence_sha256, approved_by, created_at
				FROM control.experiment_approvals WHERE experiment_id = e.id ORDER BY created_at DESC, id DESC LIMIT 1) a ON true
			WHERE e.dataset_id = $1 ORDER BY e.created_at DESC LIMIT 20`, datasetID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var e Experiment
			var baseline, candidate []byte
			var aid, aexperiment, adecision, acomment, aevidence, aby sql.NullString
			var aat sql.NullTime
			if err := rows.Scan(&e.ID, &e.DatasetID, &e.DatasetRevision, &e.BaselineVersion, &e.CandidateVersion,
				&e.Decision, &e.Reason, &e.MaxPassRateDrop, &e.MaxCostIncrease,
				&e.MaxDurationIncrease, &baseline, &candidate, &e.EvidenceSHA256, &e.CreatedAt,
				&aid, &aexperiment, &adecision, &acomment, &aevidence, &aby, &aat); err != nil {
				return err
			}
			if err := decodeExperimentMetrics(baseline, &e.Baseline); err != nil {
				return err
			}
			if err := decodeExperimentMetrics(candidate, &e.Candidate); err != nil {
				return err
			}
			e.CreatedAt = e.CreatedAt.UTC()
			if aid.Valid && aat.Valid {
				e.Approval = &ExperimentApproval{ID: aid.String, ExperimentID: aexperiment.String, Decision: adecision.String, Comment: acomment.String, EvidenceSHA256: aevidence.String, ApprovedBy: aby.String, CreatedAt: aat.Time.UTC()}
			}
			out = append(out, e)
		}
		return rows.Err()
	})
	return out, err
}

// GetExperiment returns one comparison by ID.
func (s *Store) GetExperiment(ctx context.Context, tenant, id string) (out Experiment, err error) {
	err = s.inTenant(ctx, tenant, func(tx *sql.Tx) error {
		var baseline, candidate []byte
		var aid, aexperiment, adecision, acomment, aevidence, aby sql.NullString
		var aat sql.NullTime
		err := tx.QueryRowContext(ctx, `SELECT e.id, e.dataset_id, e.dataset_revision, e.baseline_version, e.candidate_version,
			decision, reason, max_pass_rate_drop, max_cost_increase, max_duration_increase,
			baseline, candidate, evidence_sha256, e.created_at,
			a.id, a.experiment_id, a.decision, a.comment, a.evidence_sha256, COALESCE(a.approved_by, ''), a.created_at
			FROM control.experiments e
			LEFT JOIN LATERAL (SELECT id, experiment_id, decision, comment, evidence_sha256, approved_by, created_at
				FROM control.experiment_approvals WHERE experiment_id = e.id ORDER BY created_at DESC, id DESC LIMIT 1) a ON true
			WHERE e.id = $1`, id).Scan(
			&out.ID, &out.DatasetID, &out.DatasetRevision, &out.BaselineVersion, &out.CandidateVersion,
			&out.Decision, &out.Reason, &out.MaxPassRateDrop, &out.MaxCostIncrease,
			&out.MaxDurationIncrease, &baseline, &candidate, &out.EvidenceSHA256, &out.CreatedAt,
			&aid, &aexperiment, &adecision, &acomment, &aevidence, &aby, &aat)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if err := decodeExperimentMetrics(baseline, &out.Baseline); err != nil {
			return err
		}
		if err := decodeExperimentMetrics(candidate, &out.Candidate); err != nil {
			return err
		}
		out.CreatedAt = out.CreatedAt.UTC()
		if aid.Valid && aat.Valid {
			out.Approval = &ExperimentApproval{ID: aid.String, ExperimentID: aexperiment.String, Decision: adecision.String, Comment: acomment.String, EvidenceSHA256: aevidence.String, ApprovedBy: aby.String, CreatedAt: aat.Time.UTC()}
		}
		return nil
	})
	return out, err
}

// EvidenceHash returns the canonical hash used to identify a comparison.
func EvidenceHash(exp Experiment) string {
	payload := struct {
		DatasetID        string            `json:"dataset_id"`
		DatasetRevision  int               `json:"dataset_revision"`
		BaselineVersion  string            `json:"baseline_version"`
		CandidateVersion string            `json:"candidate_version"`
		Decision         string            `json:"decision"`
		Reason           string            `json:"reason"`
		PassDrop         float64           `json:"max_pass_rate_drop"`
		CostIncrease     float64           `json:"max_cost_increase"`
		DurationIncrease float64           `json:"max_duration_increase"`
		Baseline         ExperimentMetrics `json:"baseline"`
		Candidate        ExperimentMetrics `json:"candidate"`
	}{
		exp.DatasetID, exp.DatasetRevision, exp.BaselineVersion, exp.CandidateVersion, exp.Decision,
		exp.Reason, exp.MaxPassRateDrop, exp.MaxCostIncrease, exp.MaxDurationIncrease,
		exp.Baseline, exp.Candidate,
	}
	b, _ := json.Marshal(payload)
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}
