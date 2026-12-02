package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/evals"
	"github.com/bindle-ai/bindle/backend/internal/outcomes"
	"github.com/bindle-ai/bindle/backend/internal/proof"
	"github.com/bindle-ai/bindle/backend/internal/query"
)

// EvalStore is the control-plane side of evals (control.Store).
type EvalStore interface {
	ListScorers(ctx context.Context, tenant string) ([]evals.Scorer, error)
	CreateScorer(ctx context.Context, tenant, userID string, s evals.Scorer) (evals.Scorer, error)
	UpdateScorer(ctx context.Context, tenant, id string, s evals.Scorer) (evals.Scorer, error)
	DeleteScorer(ctx context.Context, tenant, id string) error
	CreateDataset(ctx context.Context, tenant, userID, name, description string) (control.Dataset, error)
	CreateDatasetFromIncident(ctx context.Context, tenant, userID, name, description, incidentID, label string, runs []evals.Run) (control.Dataset, int, error)
	ListDatasets(ctx context.Context, tenant string) ([]control.Dataset, error)
	GetDataset(ctx context.Context, tenant, id string) (control.Dataset, []evals.Run, error)
	SetDatasetStatus(ctx context.Context, tenant, id, status string) (control.Dataset, error)
	AddDatasetItems(ctx context.Context, tenant, id string, runs []evals.Run) (int, error)
	RemoveDatasetItem(ctx context.Context, tenant, id, traceID string) error
	DeleteDataset(ctx context.Context, tenant, id string) error
	RecordEvalRun(ctx context.Context, tenant, userID, datasetID string, items int, tallies []evals.Tally, failures []control.Failure) (control.EvalRun, error)
	ListEvalRuns(ctx context.Context, tenant, datasetID string) ([]control.EvalRun, error)
	CreateExperiment(ctx context.Context, tenant, userID string, exp control.Experiment) (control.Experiment, error)
	ListExperiments(ctx context.Context, tenant, datasetID string) ([]control.Experiment, error)
	GetExperiment(ctx context.Context, tenant, id string) (control.Experiment, error)
	RecordExperimentApproval(ctx context.Context, tenant, userID, experimentID, decision, comment string) (control.ExperimentApproval, error)
}

type experimentEvidenceStore interface {
	TraceEvidence(ctx context.Context, tenant string, traceIDs []string) (map[string]query.TraceEvidence, error)
}

type outcomeSignalStore interface {
	MatchedOutcomeSignals(ctx context.Context, tenant string, since time.Time, traceIDs []string) (map[string][]outcomes.MatchedOutcome, error)
}

func (s *Server) proofOutcomeEvidence(ctx context.Context, tenant string, items []evals.Run) (map[string][]outcomes.MatchedOutcome, []string) {
	signals := map[string][]outcomes.MatchedOutcome{}
	traceIDs := make([]string, 0, len(items))
	for _, item := range items {
		if item.TraceID != "" {
			traceIDs = append(traceIDs, item.TraceID)
		}
	}
	if s.Outcomes == nil {
		return signals, nil
	}
	settings, err := s.Outcomes.GetOutcomeSettings(ctx, tenant)
	if err != nil {
		settings = outcomes.DefaultSettings()
	}
	store, ok := s.Outcomes.(outcomeSignalStore)
	if !ok || len(traceIDs) == 0 {
		return signals, settings.ReversalOutcomes
	}
	// Outcome events are retained for 90 days. Use the retention boundary
	// rather than wall-clock freshness so historical datasets remain
	// reproducible while late reversals are still visible.
	signals, err = store.MatchedOutcomeSignals(ctx, tenant, s.now().UTC().Add(-90*24*time.Hour), traceIDs)
	if err != nil {
		return map[string][]outcomes.MatchedOutcome{}, settings.ReversalOutcomes
	}
	return signals, settings.ReversalOutcomes
}

// ProofStore persists immutable, tenant-scoped Proof Packs.
type ProofStore interface {
	PutProof(ctx context.Context, tenant, id, evidenceSHA256 string, pack json.RawMessage) (control.ProofRecord, error)
	GetProof(ctx context.Context, tenant, id string) (control.ProofRecord, error)
}

type AttestationStore interface {
	PutAttestation(ctx context.Context, tenant, id, proofID, evidenceSHA256 string, attestation json.RawMessage) (control.AttestationRecord, error)
	GetAttestation(ctx context.Context, tenant, proofID string) (control.AttestationRecord, error)
}

var (
	scorerIDRe     = regexp.MustCompile(`^sc_[0-9a-f]{20}$`)
	datasetIDRe    = regexp.MustCompile(`^ds_[0-9a-f]{20}$`)
	experimentIDRe = regexp.MustCompile(`^ex_[0-9a-f]{20}$`)
	proofIDRe      = regexp.MustCompile(`^proof_[0-9a-f]{20}$`)
)

const (
	maxEvalBodyBytes = 16 << 10
	maxAddPerRequest = 100
	previewChars     = 600
	checkRunsPerVer  = 100
	checkVersions    = 5
)

func (s *Server) evalRoutes(api *http.ServeMux) {
	api.HandleFunc("GET /api/scorers", s.listScorers)
	api.HandleFunc("POST /api/scorers", s.createScorer)
	api.HandleFunc("PUT /api/scorers/{id}", s.updateScorer)
	api.HandleFunc("DELETE /api/scorers/{id}", s.deleteScorer)
	api.HandleFunc("GET /api/datasets", s.listDatasets)
	api.HandleFunc("POST /api/datasets", s.createDataset)
	api.HandleFunc("POST /api/datasets/from-incident", s.createDatasetFromIncident)
	api.HandleFunc("GET /api/datasets/{id}", s.getDataset)
	api.HandleFunc("DELETE /api/datasets/{id}", s.deleteDataset)
	api.HandleFunc("PUT /api/datasets/{id}/status", s.setDatasetStatus)
	api.HandleFunc("POST /api/datasets/{id}/items", s.addDatasetItems)
	api.HandleFunc("POST /api/datasets/{id}/items/from-problems", s.addProblemItems)
	api.HandleFunc("GET /api/problems/suggestions", s.suggestChecks)
	api.HandleFunc("DELETE /api/datasets/{id}/items/{trace}", s.removeDatasetItem)
	api.HandleFunc("POST /api/datasets/{id}/evaluate", s.evaluateDataset)
	api.HandleFunc("GET /api/datasets/{id}/evals", s.listEvalRuns)
	api.HandleFunc("GET /api/datasets/{id}/export", s.exportDataset)
	api.HandleFunc("POST /api/experiments", s.createExperiment)
	api.HandleFunc("GET /api/experiments", s.listExperiments)
	api.HandleFunc("GET /api/experiments/{id}", s.getExperiment)
	api.HandleFunc("GET /api/experiments/{id}/export", s.exportExperiment)
	api.HandleFunc("GET /api/experiments/{id}/proof", s.getExperimentProof)
	api.HandleFunc("GET /api/experiments/{id}/proof/export", s.exportExperimentProof)
	api.HandleFunc("GET /api/experiments/{id}/episode/export", s.exportExperimentEpisode)
	api.HandleFunc("POST /api/experiments/{id}/proof", s.createExperimentProof)
	api.HandleFunc("GET /api/experiments/{id}/attestation", s.getExperimentAttestation)
	api.HandleFunc("POST /api/experiments/{id}/attestation", s.putExperimentAttestation)
	api.HandleFunc("GET /api/proofs/diff", s.diffStoredProofs)
	api.HandleFunc("GET /api/proofs/{id}", s.getStoredProof)
	api.HandleFunc("POST /api/experiments/{id}/approval", s.approveExperiment)
	api.HandleFunc("GET /api/agents/checks", s.agentChecks)
}

func (s *Server) evalsOn(w http.ResponseWriter) bool {
	if s.Evals == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "evals are not configured")
		return false
	}
	return true
}

func (s *Server) evalError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case evals.IsInvalid(err):
		badRequest(w, err.Error())
	case errors.Is(err, control.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", "not found")
	case errors.Is(err, control.ErrDuplicate):
		writeError(w, http.StatusConflict, "conflict", "that name is already used")
	default:
		s.storeError(w, r, err)
	}
}

// ---- checks ----------------------------------------------------------------

type scorerBody struct {
	Name          string  `json:"name"`
	Kind          string  `json:"kind"`
	Agent         string  `json:"agent"`
	Value         string  `json:"value"`
	Number        float64 `json:"number"`
	CaseSensitive bool    `json:"case_sensitive"`
	Enabled       *bool   `json:"enabled"`
}

func (b scorerBody) scorer() evals.Scorer {
	enabled := b.Enabled == nil || *b.Enabled
	return evals.Scorer{Name: strings.TrimSpace(b.Name), Kind: b.Kind, Agent: strings.TrimSpace(b.Agent), Value: b.Value, Number: b.Number, CaseSensitive: b.CaseSensitive, Enabled: enabled}
}

func (s *Server) listScorers(w http.ResponseWriter, r *http.Request) {
	if !s.evalsOn(w) {
		return
	}
	out, err := s.Evals.ListScorers(r.Context(), tenantFrom(r.Context()))
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"scorers": out})
}

func (s *Server) scorerWrite(w http.ResponseWriter, r *http.Request) (evals.Scorer, bool) {
	if !s.evalsOn(w) {
		return evals.Scorer{}, false
	}
	if !principalFrom(r.Context()).CanManageKeys() {
		writeError(w, http.StatusForbidden, "forbidden", "only owners and admins can change checks")
		return evals.Scorer{}, false
	}
	if r.Method == http.MethodDelete {
		return evals.Scorer{}, true
	}
	var b scorerBody
	if !decodeBodyLimit(w, r, &b, maxEvalBodyBytes) {
		return evals.Scorer{}, false
	}
	return b.scorer(), true
}

func (s *Server) createScorer(w http.ResponseWriter, r *http.Request) {
	sc, ok := s.scorerWrite(w, r)
	if !ok {
		return
	}
	if err := evals.Validate(sc); err != nil {
		badRequest(w, err.Error())
		return
	}
	p := principalFrom(r.Context())
	out, err := s.Evals.CreateScorer(r.Context(), p.TenantID, p.UserID, sc)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (s *Server) updateScorer(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !scorerIDRe.MatchString(id) {
		badRequest(w, "invalid check ID")
		return
	}
	sc, ok := s.scorerWrite(w, r)
	if !ok {
		return
	}
	// The stored kind is kept; the store validates against it.
	out, err := s.Evals.UpdateScorer(r.Context(), tenantFrom(r.Context()), id, sc)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) deleteScorer(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !scorerIDRe.MatchString(id) {
		badRequest(w, "invalid check ID")
		return
	}
	if _, ok := s.scorerWrite(w, r); !ok {
		return
	}
	if err := s.Evals.DeleteScorer(r.Context(), tenantFrom(r.Context()), id); err != nil {
		s.evalError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---- datasets --------------------------------------------------------------

func (s *Server) datasetID(w http.ResponseWriter, r *http.Request) (string, bool) {
	if !s.evalsOn(w) {
		return "", false
	}
	id := r.PathValue("id")
	if !datasetIDRe.MatchString(id) {
		badRequest(w, "invalid dataset ID")
		return "", false
	}
	return id, true
}

func (s *Server) listDatasets(w http.ResponseWriter, r *http.Request) {
	if !s.evalsOn(w) {
		return
	}
	out, err := s.Evals.ListDatasets(r.Context(), tenantFrom(r.Context()))
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"datasets": out})
}

func (s *Server) createDataset(w http.ResponseWriter, r *http.Request) {
	if !s.evalsOn(w) {
		return
	}
	var b struct {
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	if !decodeBodyLimit(w, r, &b, maxEvalBodyBytes) {
		return
	}
	p := principalFrom(r.Context())
	out, err := s.Evals.CreateDataset(r.Context(), p.TenantID, p.UserID, b.Name, b.Description)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (s *Server) createDatasetFromIncident(w http.ResponseWriter, r *http.Request) {
	if !s.evalsOn(w) || !s.alertingAllowed(w, r, false) {
		return
	}
	var b struct {
		IncidentID string `json:"incident_id"`
		Name       string `json:"name"`
	}
	if !decodeBodyLimit(w, r, &b, maxEvalBodyBytes) {
		return
	}
	if !incidentIDRe.MatchString(b.IncidentID) {
		badRequest(w, "invalid incident ID")
		return
	}
	p := principalFrom(r.Context())
	incident, err := s.Alerting.GetAlertIncident(r.Context(), p.TenantID, b.IncidentID)
	if err != nil {
		s.alertingError(w, r, err, "incident")
		return
	}
	traceIDs, err := s.Alerting.ListIncidentTraces(r.Context(), p.TenantID, b.IncidentID, maxAddPerRequest)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	runs, err := s.Store.RunsForEval(r.Context(), p.TenantID, traceIDs)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	name := strings.TrimSpace(b.Name)
	if name == "" {
		name = "Incident: " + strings.Join(strings.Fields(preview(incident.Summary)), " ")
	}
	label := "Incident: " + strings.Join(strings.Fields(preview(incident.Summary)), " ")
	d, added, err := s.Evals.CreateDatasetFromIncident(r.Context(), p.TenantID, p.UserID, name,
		"Evidence captured from an alert incident.", b.IncidentID, label, runs)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"dataset":     d,
		"incident_id": b.IncidentID,
		"added":       added,
		"found":       len(runs),
	})
}

func (s *Server) setDatasetStatus(w http.ResponseWriter, r *http.Request) {
	id, ok := s.datasetID(w, r)
	if !ok {
		return
	}
	var b struct {
		Status string `json:"status"`
	}
	if !decodeBodyLimit(w, r, &b, maxEvalBodyBytes) {
		return
	}
	out, err := s.Evals.SetDatasetStatus(r.Context(), tenantFrom(r.Context()), id, strings.TrimSpace(b.Status))
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func preview(s string) string {
	if len(s) <= previewChars {
		return s
	}
	cut := previewChars
	for cut > 0 && (s[cut]&0xC0) == 0x80 {
		cut--
	}
	return s[:cut] + "…"
}

func (s *Server) getDataset(w http.ResponseWriter, r *http.Request) {
	id, ok := s.datasetID(w, r)
	if !ok {
		return
	}
	d, items, err := s.Evals.GetDataset(r.Context(), tenantFrom(r.Context()), id)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	for i := range items {
		items[i].Input, items[i].Output = preview(items[i].Input), preview(items[i].Output)
	}
	writeJSON(w, http.StatusOK, map[string]any{"dataset": d, "items": items})
}

func (s *Server) deleteDataset(w http.ResponseWriter, r *http.Request) {
	id, ok := s.datasetID(w, r)
	if !ok {
		return
	}
	if !principalFrom(r.Context()).CanManageKeys() {
		writeError(w, http.StatusForbidden, "forbidden", "only owners and admins can delete datasets")
		return
	}
	if err := s.Evals.DeleteDataset(r.Context(), tenantFrom(r.Context()), id); err != nil {
		s.evalError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) addDatasetItems(w http.ResponseWriter, r *http.Request) {
	id, ok := s.datasetID(w, r)
	if !ok {
		return
	}
	var b struct {
		TraceIDs []string `json:"trace_ids"`
	}
	if !decodeBodyLimit(w, r, &b, maxEvalBodyBytes) {
		return
	}
	if len(b.TraceIDs) == 0 || len(b.TraceIDs) > maxAddPerRequest {
		badRequest(w, "trace_ids must list 1 to 100 runs")
		return
	}
	seen := map[string]bool{}
	ids := make([]string, 0, len(b.TraceIDs))
	for _, t := range b.TraceIDs {
		t = strings.ToLower(t)
		if !traceIDRe.MatchString(t) {
			badRequest(w, "invalid trace ID")
			return
		}
		if !seen[t] {
			seen[t] = true
			ids = append(ids, t)
		}
	}
	tenant := tenantFrom(r.Context())
	runs, err := s.Store.RunsForEval(r.Context(), tenant, ids)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	added, err := s.Evals.AddDatasetItems(r.Context(), tenant, id, runs)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"added": added, "found": len(runs), "requested": len(ids)})
}

func (s *Server) removeDatasetItem(w http.ResponseWriter, r *http.Request) {
	id, ok := s.datasetID(w, r)
	if !ok {
		return
	}
	trace := strings.ToLower(r.PathValue("trace"))
	if !traceIDRe.MatchString(trace) {
		badRequest(w, "invalid trace ID")
		return
	}
	if err := s.Evals.RemoveDatasetItem(r.Context(), tenantFrom(r.Context()), id, trace); err != nil {
		s.evalError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// grade runs every enabled check that applies to each run.
func grade(scorers []evals.Scorer, runs []evals.Run) ([]evals.Tally, []control.Failure) {
	tallies := make([]evals.Tally, 0, len(scorers))
	var failures []control.Failure
	for _, sc := range scorers {
		if !sc.Enabled {
			continue
		}
		t := evals.Tally{ScorerID: sc.ID, Name: sc.Name}
		for _, run := range runs {
			if !sc.Applies(run.Agent) {
				continue
			}
			res := evals.Evaluate(sc, run)
			t.Add(res)
			if !res.Pass && !res.Skipped {
				failures = append(failures, control.Failure{TraceID: run.TraceID, ScorerID: sc.ID, Scorer: sc.Name, Detail: res.Detail})
			}
		}
		tallies = append(tallies, t)
	}
	return tallies, failures
}

func (s *Server) evaluateDataset(w http.ResponseWriter, r *http.Request) {
	id, ok := s.datasetID(w, r)
	if !ok {
		return
	}
	p := principalFrom(r.Context())
	_, items, err := s.Evals.GetDataset(r.Context(), p.TenantID, id)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	scorers, err := s.Evals.ListScorers(r.Context(), p.TenantID)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	tallies, failures := grade(scorers, items)
	out, err := s.Evals.RecordEvalRun(r.Context(), p.TenantID, p.UserID, id, len(items), tallies, failures)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) listEvalRuns(w http.ResponseWriter, r *http.Request) {
	id, ok := s.datasetID(w, r)
	if !ok {
		return
	}
	out, err := s.Evals.ListEvalRuns(r.Context(), tenantFrom(r.Context()), id)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"evals": out})
}

// exportDataset streams the dataset as JSON Lines, for model-graded evals
// run in the customer's own environment (results come back through
// bindle.score with each line's trace_id).
func (s *Server) exportDataset(w http.ResponseWriter, r *http.Request) {
	id, ok := s.datasetID(w, r)
	if !ok {
		return
	}
	d, items, err := s.Evals.GetDataset(r.Context(), tenantFrom(r.Context()), id)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/x-ndjson")
	w.Header().Set("Content-Disposition", `attachment; filename="`+safeFilename(d.Name)+`.jsonl"`)
	enc := json.NewEncoder(w)
	for _, it := range items {
		if err := enc.Encode(it); err != nil {
			return
		}
	}
}

type experimentBody struct {
	DatasetID           string   `json:"dataset_id"`
	BaselineVersion     string   `json:"baseline_version"`
	CandidateVersion    string   `json:"candidate_version"`
	MaxPassRateDrop     *float64 `json:"max_pass_rate_drop"`
	MaxCostIncrease     *float64 `json:"max_cost_increase"`
	MaxDurationIncrease *float64 `json:"max_duration_increase"`
}

const (
	defaultPassRateDrop     = 0.05
	defaultCostIncrease     = 0.10
	defaultDurationIncrease = 0.20
	minExperimentRuns       = 5
)

func experimentMetric(version string, runs []evals.Run, scorers []evals.Scorer, evidence map[string]query.TraceEvidence, matched map[string][]outcomes.OutcomeFact, settings outcomes.Settings) control.ExperimentMetrics {
	tallies, _ := grade(scorers, runs)
	passed, failed := 0, 0
	for _, t := range tallies {
		passed += t.Passed
		failed += t.Failed
	}
	graded := passed + failed
	passRate := 0.0
	if graded > 0 {
		passRate = float64(passed) / float64(graded)
	}
	cost, duration := 0.0, 0.0
	costKnown := len(runs) > 0
	failedRuns := 0
	for _, run := range runs {
		cost += run.CostUSD
		duration += run.DurationMs
		costKnown = costKnown && run.CostKnown
		if run.Failed {
			failedRuns++
		}
	}
	if len(runs) > 0 {
		cost /= float64(len(runs))
		duration /= float64(len(runs))
	}
	failureRate := 0.0
	if len(runs) > 0 {
		failureRate = float64(failedRuns) / float64(len(runs))
	}
	metric := control.ExperimentMetrics{
		Version: version, Runs: len(runs), Graded: graded,
		PassRate: passRate, FailureRate: failureRate,
		CostPerRun: cost, CostKnown: costKnown, DurationMs: duration,
		Checks: tallies,
	}
	scorePassed, scoreFailed := 0, 0
	outcomeRuns, outcomeSuccess := 0, 0
	driftRuns := 0
	for _, run := range runs {
		ev := evidence[run.TraceID]
		for _, score := range ev.Scores {
			scorePassed += int(score.Passed)
			scoreFailed += int(score.Failed)
		}
		facts := append([]outcomes.OutcomeFact{}, matched[run.TraceID]...)
		for _, outcome := range ev.Outcomes {
			facts = append(facts, outcomes.OutcomeFact{Name: outcome.Name, Success: outcome.Failed == 0})
		}
		if len(facts) > 0 {
			outcomeRuns++
			ok := true
			for _, fact := range facts {
				if !fact.Success || settings.IsReversal(fact.Name) {
					ok = false
					break
				}
			}
			if ok {
				outcomeSuccess++
			}
		}
		if ev.ContractDrift {
			driftRuns++
		}
	}
	metric.CustomerScores = scorePassed + scoreFailed
	if metric.CustomerScores > 0 {
		metric.CustomerScorePassRate = float64(scorePassed) / float64(metric.CustomerScores)
	}
	metric.OutcomeRuns = outcomeRuns
	if outcomeRuns > 0 {
		metric.OutcomeSuccessRate = float64(outcomeSuccess) / float64(outcomeRuns)
	}
	metric.ContractDriftRuns = driftRuns
	return metric
}

func experimentDecision(baseline, candidate control.ExperimentMetrics, passDrop, costIncrease, durationIncrease float64) (string, string) {
	if baseline.Runs < minExperimentRuns || candidate.Runs < minExperimentRuns {
		return "inconclusive", fmt.Sprintf("needs at least %d runs for each version", minExperimentRuns)
	}
	if baseline.Graded == 0 || candidate.Graded == 0 {
		comparableScores := baseline.CustomerScores > 0 && candidate.CustomerScores > 0
		comparableOutcomes := baseline.OutcomeRuns > 0 && candidate.OutcomeRuns > 0
		if !comparableScores && !comparableOutcomes {
			return "inconclusive", "no comparable check, customer score or business outcome results were available for both versions"
		}
	}
	reasons := []string{}
	if baseline.PassRate-candidate.PassRate > passDrop {
		reasons = append(reasons, fmt.Sprintf("pass rate dropped %.1f percentage points", (baseline.PassRate-candidate.PassRate)*100))
	}
	if candidate.FailureRate-baseline.FailureRate > passDrop {
		reasons = append(reasons, fmt.Sprintf("failed-run rate increased %.1f percentage points", (candidate.FailureRate-baseline.FailureRate)*100))
	}
	if baseline.CostKnown && candidate.CostKnown && baseline.CostPerRun > 0 &&
		candidate.CostPerRun > baseline.CostPerRun*(1+costIncrease) {
		reasons = append(reasons, fmt.Sprintf("cost per run increased %.1f%%", (candidate.CostPerRun/baseline.CostPerRun-1)*100))
	}
	if baseline.DurationMs > 0 && candidate.DurationMs > baseline.DurationMs*(1+durationIncrease) {
		reasons = append(reasons, fmt.Sprintf("duration increased %.1f%%", (candidate.DurationMs/baseline.DurationMs-1)*100))
	}
	if baseline.CustomerScores > 0 && candidate.CustomerScores > 0 &&
		baseline.CustomerScorePassRate-candidate.CustomerScorePassRate > passDrop {
		reasons = append(reasons, fmt.Sprintf("customer score pass rate dropped %.1f percentage points", (baseline.CustomerScorePassRate-candidate.CustomerScorePassRate)*100))
	}
	if baseline.OutcomeRuns > 0 && candidate.OutcomeRuns > 0 &&
		baseline.OutcomeSuccessRate-candidate.OutcomeSuccessRate > passDrop {
		reasons = append(reasons, fmt.Sprintf("business outcome success dropped %.1f percentage points", (baseline.OutcomeSuccessRate-candidate.OutcomeSuccessRate)*100))
	}
	if baseline.Runs > 0 && candidate.Runs > 0 &&
		float64(candidate.ContractDriftRuns)/float64(candidate.Runs)-float64(baseline.ContractDriftRuns)/float64(baseline.Runs) > passDrop {
		reasons = append(reasons, fmt.Sprintf("contract drift increased %.1f percentage points", (float64(candidate.ContractDriftRuns)/float64(candidate.Runs)-float64(baseline.ContractDriftRuns)/float64(baseline.Runs))*100))
	}
	if len(reasons) > 0 {
		return "blocked", strings.Join(reasons, "; ")
	}
	return "approved", "candidate stayed within the configured quality, cost and latency tolerances"
}

func (s *Server) createExperiment(w http.ResponseWriter, r *http.Request) {
	if !s.evalsOn(w) {
		return
	}
	var b experimentBody
	if !decodeBodyLimit(w, r, &b, maxEvalBodyBytes) {
		return
	}
	if !datasetIDRe.MatchString(b.DatasetID) {
		badRequest(w, "invalid dataset ID")
		return
	}
	baselineVersion := strings.TrimSpace(b.BaselineVersion)
	candidateVersion := strings.TrimSpace(b.CandidateVersion)
	if baselineVersion == "" || candidateVersion == "" || baselineVersion == candidateVersion ||
		len(baselineVersion) > maxFilterLen || len(candidateVersion) > maxFilterLen {
		badRequest(w, "choose two different versions")
		return
	}
	passDrop, costIncrease, durationIncrease := defaultPassRateDrop, defaultCostIncrease, defaultDurationIncrease
	if b.MaxPassRateDrop != nil {
		passDrop = *b.MaxPassRateDrop
	}
	if b.MaxCostIncrease != nil {
		costIncrease = *b.MaxCostIncrease
	}
	if b.MaxDurationIncrease != nil {
		durationIncrease = *b.MaxDurationIncrease
	}
	if passDrop < 0 || passDrop > 1 || costIncrease < 0 || costIncrease > 10 || durationIncrease < 0 || durationIncrease > 10 {
		badRequest(w, "tolerances are outside the supported range")
		return
	}
	p := principalFrom(r.Context())
	dataset, items, err := s.Evals.GetDataset(r.Context(), p.TenantID, b.DatasetID)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	baseline, candidate := []evals.Run{}, []evals.Run{}
	for _, item := range items {
		switch item.Version {
		case baselineVersion:
			baseline = append(baseline, item)
		case candidateVersion:
			candidate = append(candidate, item)
		}
	}
	if len(baseline) == 0 || len(candidate) == 0 {
		badRequest(w, "the dataset needs runs for both selected versions")
		return
	}
	scorers, err := s.Evals.ListScorers(r.Context(), p.TenantID)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	evidence := map[string]query.TraceEvidence{}
	if richer, ok := s.Store.(experimentEvidenceStore); ok {
		ids := make([]string, 0, len(items))
		for _, item := range items {
			ids = append(ids, item.TraceID)
		}
		evidence, err = richer.TraceEvidence(r.Context(), p.TenantID, ids)
		if err != nil {
			s.storeError(w, r, err)
			return
		}
	}
	matched := map[string][]outcomes.OutcomeFact{}
	settings := outcomes.DefaultSettings()
	if s.Outcomes != nil {
		if extra, e := s.Outcomes.MatchedOutcomes(r.Context(), p.TenantID, s.now().Add(-30*24*time.Hour)); e == nil {
			matched = extra
		}
		if configured, e := s.Outcomes.GetOutcomeSettings(r.Context(), p.TenantID); e == nil {
			settings = configured
		}
	}
	bm := experimentMetric(baselineVersion, baseline, scorers, evidence, matched, settings)
	cm := experimentMetric(candidateVersion, candidate, scorers, evidence, matched, settings)
	decision, reason := experimentDecision(bm, cm, passDrop, costIncrease, durationIncrease)
	exp := control.Experiment{
		DatasetID: b.DatasetID, DatasetRevision: dataset.Revision, BaselineVersion: baselineVersion, CandidateVersion: candidateVersion,
		Decision: decision, Reason: reason, MaxPassRateDrop: passDrop,
		MaxCostIncrease: costIncrease, MaxDurationIncrease: durationIncrease,
		Baseline: bm, Candidate: cm,
	}
	exp.EvidenceSHA256 = control.EvidenceHash(exp)
	out, err := s.Evals.CreateExperiment(r.Context(), p.TenantID, p.UserID, exp)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (s *Server) listExperiments(w http.ResponseWriter, r *http.Request) {
	if !s.evalsOn(w) {
		return
	}
	datasetID := r.URL.Query().Get("dataset_id")
	if !datasetIDRe.MatchString(datasetID) {
		badRequest(w, "invalid dataset ID")
		return
	}
	out, err := s.Evals.ListExperiments(r.Context(), tenantFrom(r.Context()), datasetID)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"experiments": out})
}

func (s *Server) experimentID(w http.ResponseWriter, r *http.Request) (string, bool) {
	if !s.evalsOn(w) {
		return "", false
	}
	id := r.PathValue("id")
	if !experimentIDRe.MatchString(id) {
		badRequest(w, "invalid experiment ID")
		return "", false
	}
	return id, true
}

func (s *Server) getExperiment(w http.ResponseWriter, r *http.Request) {
	id, ok := s.experimentID(w, r)
	if !ok {
		return
	}
	out, err := s.Evals.GetExperiment(r.Context(), tenantFrom(r.Context()), id)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) approveExperiment(w http.ResponseWriter, r *http.Request) {
	id, ok := s.experimentID(w, r)
	if !ok {
		return
	}
	if !principalFrom(r.Context()).CanManageKeys() {
		writeError(w, http.StatusForbidden, "forbidden", "only owners and admins can record a release decision")
		return
	}
	var b struct {
		Decision string `json:"decision"`
		Comment  string `json:"comment"`
	}
	if !decodeBodyLimit(w, r, &b, maxEvalBodyBytes) {
		return
	}
	p := principalFrom(r.Context())
	out, err := s.Evals.RecordExperimentApproval(r.Context(), p.TenantID, p.UserID, id, strings.TrimSpace(b.Decision), b.Comment)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (s *Server) exportExperiment(w http.ResponseWriter, r *http.Request) {
	id, ok := s.experimentID(w, r)
	if !ok {
		return
	}
	out, err := s.Evals.GetExperiment(r.Context(), tenantFrom(r.Context()), id)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Disposition", `attachment; filename="`+out.ID+`.json"`)
	_ = json.NewEncoder(w).Encode(out)
}

func (s *Server) experimentProof(r *http.Request) (proof.Pack, error) {
	id := r.PathValue("id")
	experiment, err := s.Evals.GetExperiment(r.Context(), tenantFrom(r.Context()), id)
	if err != nil {
		return proof.Pack{}, err
	}
	dataset, items, err := s.Evals.GetDataset(r.Context(), tenantFrom(r.Context()), experiment.DatasetID)
	if err != nil {
		return proof.Pack{}, err
	}
	evalRuns, err := s.Evals.ListEvalRuns(r.Context(), tenantFrom(r.Context()), experiment.DatasetID)
	if err != nil {
		return proof.Pack{}, err
	}
	var evaluatorResults []control.EvaluatorResultRecord
	if s.EvaluatorResults != nil {
		evaluatorResults, err = s.EvaluatorResults.ListEvaluatorResults(r.Context(), tenantFrom(r.Context()), experiment.DatasetID)
		if err != nil {
			return proof.Pack{}, err
		}
	}
	var reviews []control.ReviewCase
	if s.Reviews != nil {
		reviews, err = s.Reviews.ListReviewCases(r.Context(), tenantFrom(r.Context()), "", 100)
		if err != nil {
			return proof.Pack{}, err
		}
	}
	outcomeSignals, reversalOutcomes := s.proofOutcomeEvidence(r.Context(), tenantFrom(r.Context()), items)
	return proof.Build(proof.Inputs{
		Experiment:       experiment,
		Dataset:          dataset,
		Items:            items,
		EvalRuns:         evalRuns,
		EvaluatorResults: evaluatorResults,
		Reviews:          reviews,
		OutcomeSignals:   outcomeSignals,
		ReversalOutcomes: reversalOutcomes,
	})
}

func (s *Server) getExperimentProof(w http.ResponseWriter, r *http.Request) {
	_, ok := s.experimentID(w, r)
	if !ok {
		return
	}
	out, err := s.experimentProof(r)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) createExperimentProof(w http.ResponseWriter, r *http.Request) {
	_, ok := s.experimentID(w, r)
	if !ok {
		return
	}
	if s.Proofs == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "proof storage is not configured")
		return
	}
	out, err := s.experimentProof(r)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	pack, err := json.Marshal(out)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	if _, err := s.Proofs.PutProof(r.Context(), tenantFrom(r.Context()), out.ProofID, out.EvidenceSHA256, pack); err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (s *Server) getStoredProof(w http.ResponseWriter, r *http.Request) {
	if s.Proofs == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "proof storage is not configured")
		return
	}
	id := r.PathValue("id")
	if !proofIDRe.MatchString(id) {
		badRequest(w, "invalid proof ID")
		return
	}
	record, err := s.Proofs.GetProof(r.Context(), tenantFrom(r.Context()), id)
	if errors.Is(err, control.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "not found")
		return
	}
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	var out proof.Pack
	if err := json.Unmarshal(record.Pack, &out); err != nil {
		s.storeError(w, r, fmt.Errorf("decode stored proof: %w", err))
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) diffStoredProofs(w http.ResponseWriter, r *http.Request) {
	if s.Proofs == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "proof storage is not configured")
		return
	}
	leftID, rightID := r.URL.Query().Get("left"), r.URL.Query().Get("right")
	if !proofIDRe.MatchString(leftID) || !proofIDRe.MatchString(rightID) || leftID == rightID {
		badRequest(w, "left and right must be two different proof IDs")
		return
	}
	left, err := s.Proofs.GetProof(r.Context(), tenantFrom(r.Context()), leftID)
	if errors.Is(err, control.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "left proof not found")
		return
	}
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	right, err := s.Proofs.GetProof(r.Context(), tenantFrom(r.Context()), rightID)
	if errors.Is(err, control.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "right proof not found")
		return
	}
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	var leftPack, rightPack proof.Pack
	if err := json.Unmarshal(left.Pack, &leftPack); err != nil {
		s.storeError(w, r, fmt.Errorf("decode left proof: %w", err))
		return
	}
	if err := json.Unmarshal(right.Pack, &rightPack); err != nil {
		s.storeError(w, r, fmt.Errorf("decode right proof: %w", err))
		return
	}
	writeJSON(w, http.StatusOK, proof.Diff(leftPack, rightPack))
}

func (s *Server) getExperimentAttestation(w http.ResponseWriter, r *http.Request) {
	_, ok := s.experimentID(w, r)
	if !ok {
		return
	}
	if s.Attestations == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "release attestations are not configured")
		return
	}
	pack, err := s.experimentProof(r)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	record, err := s.Attestations.GetAttestation(r.Context(), tenantFrom(r.Context()), pack.ProofID)
	if errors.Is(err, control.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "no release attestation exists for this proof")
		return
	}
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	var att proof.Attestation
	if err := json.Unmarshal(record.Attestation, &att); err != nil {
		s.storeError(w, r, fmt.Errorf("decode stored attestation: %w", err))
		return
	}
	if err := proof.VerifyAttestation(att); err != nil {
		s.storeError(w, r, fmt.Errorf("stored attestation failed verification: %w", err))
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"attestation": att, "created_at": record.CreatedAt})
}

func (s *Server) putExperimentAttestation(w http.ResponseWriter, r *http.Request) {
	_, ok := s.experimentID(w, r)
	if !ok {
		return
	}
	if s.Attestations == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "release attestations are not configured")
		return
	}
	if !principalFrom(r.Context()).CanManageKeys() {
		writeError(w, http.StatusForbidden, "forbidden", "only owners and admins can attach release attestations")
		return
	}
	var att proof.Attestation
	if !decodeBodyLimit(w, r, &att, 32<<10) {
		return
	}
	if err := proof.VerifyAttestation(att); err != nil {
		badRequest(w, err.Error())
		return
	}
	pack, err := s.experimentProof(r)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	if att.ProofID != pack.ProofID || att.EvidenceSHA256 != pack.EvidenceSHA256 {
		writeError(w, http.StatusConflict, "conflict", "attestation does not match the current Proof Pack")
		return
	}
	raw, err := json.Marshal(att)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	record, err := s.Attestations.PutAttestation(r.Context(), tenantFrom(r.Context()), att.AttestationID, att.ProofID, att.EvidenceSHA256, raw)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"attestation": att, "created_at": record.CreatedAt})
}

func (s *Server) exportExperimentProof(w http.ResponseWriter, r *http.Request) {
	_, ok := s.experimentID(w, r)
	if !ok {
		return
	}
	out, err := s.experimentProof(r)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Disposition", `attachment; filename="`+out.ProofID+`.json"`)
	_ = json.NewEncoder(w).Encode(out)
}

func (s *Server) exportExperimentEpisode(w http.ResponseWriter, r *http.Request) {
	_, ok := s.experimentID(w, r)
	if !ok {
		return
	}
	pack, err := s.experimentProof(r)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	episode, err := proof.BuildEpisode(pack)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Disposition", `attachment; filename="`+episode.EpisodeID+`.json"`)
	_ = json.NewEncoder(w).Encode(episode)
}

var unsafeFile = regexp.MustCompile(`[^A-Za-z0-9._-]+`)

func safeFilename(name string) string {
	f := strings.Trim(unsafeFile.ReplaceAllString(name, "-"), "-.")
	if f == "" {
		return "dataset"
	}
	if len(f) > 60 {
		f = f[:60]
	}
	return f
}

// ---- checks per agent version (live traffic) -------------------------------

type versionChecks struct {
	Version     string        `json:"version"`
	RunsChecked int           `json:"runs_checked"`
	Checks      []evals.Tally `json:"checks"`
}

// agentChecks grades a sample of each version's latest runs (up to 100 per
// version, 5 most recent versions) with the enabled checks, and adds
// bindle.score() results.
func (s *Server) agentChecks(w http.ResponseWriter, r *http.Request) {
	if !s.evalsOn(w) {
		return
	}
	agent := r.URL.Query().Get("agent")
	if len(agent) > maxFilterLen {
		badRequest(w, "agent is too long")
		return
	}
	name, from, to, ok := s.window(w, r, "7d")
	if !ok {
		return
	}
	tenant := tenantFrom(r.Context())
	scorers, err := s.Evals.ListScorers(r.Context(), tenant)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	var applicable []evals.Scorer
	for _, sc := range scorers {
		if sc.Enabled && sc.Applies(agent) {
			applicable = append(applicable, sc)
		}
	}
	versions, err := s.Store.AgentVersions(r.Context(), tenant, agent, from, to)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	if len(versions) > checkVersions {
		versions = versions[:checkVersions]
	}
	out := []versionChecks{}
	if len(applicable) > 0 {
		for _, v := range versions {
			runs, err := s.Store.ListRuns(r.Context(), tenant, query.RunFilter{From: from, To: to, Agent: agent, Version: v.Version, Limit: checkRunsPerVer})
			if err != nil {
				s.storeError(w, r, err)
				return
			}
			ids := make([]string, 0, len(runs))
			for _, run := range runs {
				ids = append(ids, run.TraceID)
			}
			er, err := s.Store.RunsForEval(r.Context(), tenant, ids)
			if err != nil {
				s.storeError(w, r, err)
				return
			}
			tallies, _ := grade(applicable, er)
			out = append(out, versionChecks{Version: v.Version, RunsChecked: len(er), Checks: tallies})
		}
	}
	scores, err := s.Store.Scores(r.Context(), tenant, agent, from, to)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"window": name, "agent": agent, "versions": out, "scores": scores})
}
