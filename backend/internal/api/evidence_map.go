package api

import (
	"errors"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/evals"
	"github.com/bindle-ai/bindle/backend/internal/outcomes"
	"github.com/bindle-ai/bindle/backend/internal/proof"
)

type evidenceMapNode struct {
	ID     string `json:"id"`
	Kind   string `json:"kind"`
	Label  string `json:"label"`
	Detail string `json:"detail"`
	Status string `json:"status"`
	Href   string `json:"href,omitempty"`
}

type evidenceMapEdge struct {
	From   string `json:"from"`
	To     string `json:"to"`
	Reason string `json:"reason"`
}

type evidenceProofSummary struct {
	ID                   string                `json:"id"`
	Completeness         string                `json:"completeness"`
	Decision             string                `json:"decision"`
	Reason               string                `json:"reason"`
	ContractStatus       string                `json:"contract_status"`
	OutcomeStatus        string                `json:"outcome_status"`
	OutcomeLatestAt      string                `json:"outcome_latest_at,omitempty"`
	OutcomeReversalCount int                   `json:"outcome_reversal_count,omitempty"`
	OutcomeReversalNames []string              `json:"outcome_reversal_names,omitempty"`
	ReconciliationStatus string                `json:"reconciliation_status"`
	Contradictions       []string              `json:"contradictions,omitempty"`
	EvidenceSHA256       string                `json:"evidence_sha256"`
	MissingEvidence      []string              `json:"missing_evidence"`
	MissingEvidenceLinks []evidenceMissingLink `json:"missing_evidence_links,omitempty"`
}

type evidenceMissingLink struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Href  string `json:"href"`
}

type evidenceMapResponse struct {
	Dataset     control.Dataset       `json:"dataset"`
	CurrentStep string                `json:"current_step"`
	NextAction  string                `json:"next_action"`
	Proof       *evidenceProofSummary `json:"proof,omitempty"`
	Nodes       []evidenceMapNode     `json:"nodes"`
	Edges       []evidenceMapEdge     `json:"edges"`
}

const evidenceMapRunLimit = 8

type evidenceMapFilters struct {
	Agent        string
	Version      string
	ExperimentID string
	Revision     int
}

func (s *Server) evidenceMap(w http.ResponseWriter, r *http.Request) {
	if !s.evalsOn(w) {
		return
	}
	datasetID := r.URL.Query().Get("dataset_id")
	if !datasetIDRe.MatchString(datasetID) {
		badRequest(w, "invalid dataset ID")
		return
	}
	filters, err := parseEvidenceMapFilters(r)
	if err != nil {
		badRequest(w, err.Error())
		return
	}

	dataset, items, err := s.Evals.GetDataset(r.Context(), tenantFrom(r.Context()), datasetID)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	evalRuns, err := s.Evals.ListEvalRuns(r.Context(), tenantFrom(r.Context()), datasetID)
	if err != nil {
		s.evalError(w, r, err)
		return
	}
	var evaluatorResults []control.EvaluatorResultRecord
	if s.EvaluatorResults != nil {
		evaluatorResults, err = s.EvaluatorResults.ListEvaluatorResults(r.Context(), tenantFrom(r.Context()), datasetID)
		if err != nil {
			s.storeError(w, r, err)
			return
		}
	}
	experiments, err := s.Evals.ListExperiments(r.Context(), tenantFrom(r.Context()), datasetID)
	if err != nil {
		s.evalError(w, r, err)
		return
	}

	var reviews []control.ReviewCase
	if s.Reviews != nil {
		reviews, err = s.Reviews.ListReviewCases(r.Context(), tenantFrom(r.Context()), "", 100)
		if err != nil {
			s.storeError(w, r, err)
			return
		}
	}

	items = filterEvidenceRuns(items, filters.Agent, filters.Version)
	experiments = filterEvidenceExperiments(experiments, filters.ExperimentID, filters.Revision)
	outcomeSignals, reversalOutcomes := s.proofOutcomeEvidence(r.Context(), tenantFrom(r.Context()), items)
	out := buildEvidenceMapWithOutcomeEvidence(dataset, items, evalRuns, evaluatorResults, experiments, reviews, outcomeSignals, reversalOutcomes)
	writeJSON(w, http.StatusOK, out)
}

func parseEvidenceMapFilters(r *http.Request) (evidenceMapFilters, error) {
	q := r.URL.Query()
	filters := evidenceMapFilters{
		Agent:        strings.TrimSpace(q.Get("agent")),
		Version:      strings.TrimSpace(q.Get("version")),
		ExperimentID: strings.TrimSpace(q.Get("experiment")),
	}
	for name, value := range map[string]string{"agent": filters.Agent, "version": filters.Version} {
		if len(value) > maxFilterLen {
			return evidenceMapFilters{}, errors.New(name + " filter is too long")
		}
	}
	if filters.ExperimentID != "" && !experimentIDRe.MatchString(filters.ExperimentID) {
		return evidenceMapFilters{}, errors.New("invalid experiment ID")
	}
	if raw := strings.TrimSpace(q.Get("revision")); raw != "" {
		revision, err := strconv.Atoi(raw)
		if err != nil || revision < 1 {
			return evidenceMapFilters{}, errors.New("revision must be a positive number")
		}
		filters.Revision = revision
	}
	return filters, nil
}

func filterEvidenceRuns(items []evals.Run, agent, version string) []evals.Run {
	if agent == "" && version == "" {
		return items
	}
	out := make([]evals.Run, 0, len(items))
	for _, item := range items {
		if agent != "" && item.Agent != agent {
			continue
		}
		if version != "" && item.Version != version {
			continue
		}
		out = append(out, item)
	}
	return out
}

func filterEvidenceExperiments(experiments []control.Experiment, id string, revision int) []control.Experiment {
	if id == "" && revision == 0 {
		return experiments
	}
	out := make([]control.Experiment, 0, len(experiments))
	for _, experiment := range experiments {
		if id != "" && experiment.ID != id {
			continue
		}
		if revision != 0 && experiment.DatasetRevision != revision {
			continue
		}
		out = append(out, experiment)
	}
	return out
}

func buildEvidenceMap(dataset control.Dataset, items []evals.Run, evalRuns []control.EvalRun, evaluatorResults []control.EvaluatorResultRecord, experiments []control.Experiment, reviews []control.ReviewCase) evidenceMapResponse {
	return buildEvidenceMapWithOutcomeEvidence(dataset, items, evalRuns, evaluatorResults, experiments, reviews, nil, nil)
}

func buildEvidenceMapWithOutcomeEvidence(dataset control.Dataset, items []evals.Run, evalRuns []control.EvalRun, evaluatorResults []control.EvaluatorResultRecord, experiments []control.Experiment, reviews []control.ReviewCase, outcomeSignals map[string][]outcomes.MatchedOutcome, reversalOutcomes []string) evidenceMapResponse {
	out := evidenceMapResponse{
		Dataset: dataset,
		Nodes:   []evidenceMapNode{},
		Edges:   []evidenceMapEdge{},
	}
	addNode := func(node evidenceMapNode) {
		out.Nodes = append(out.Nodes, node)
	}
	addEdge := func(from, to, reason string) {
		out.Edges = append(out.Edges, evidenceMapEdge{From: from, To: to, Reason: reason})
	}

	var incidentID string
	if dataset.SourceIncidentID != "" {
		incidentID = dataset.SourceIncidentID
		addNode(evidenceMapNode{
			ID:     "incident:" + incidentID,
			Kind:   "incident",
			Label:  "Failure detected",
			Detail: dataset.SourceLabel,
			Status: "complete",
			Href:   "/alerts",
		})
	}

	runByTrace := make(map[string]evals.Run, len(items))
	for _, item := range items {
		runByTrace[item.TraceID] = item
	}
	reviewByTrace := make(map[string][]control.ReviewCase)
	for _, review := range reviews {
		if _, ok := runByTrace[review.TraceID]; ok {
			reviewByTrace[review.TraceID] = append(reviewByTrace[review.TraceID], review)
		}
	}
	evaluatorByTrace := make(map[string][]control.EvaluatorResultRecord)
	for _, result := range evaluatorResults {
		subject := result.TraceID
		if result.DatasetItemID != "" {
			subject = result.DatasetItemID
		}
		if subject != "" {
			evaluatorByTrace[subject] = append(evaluatorByTrace[subject], result)
		}
	}

	addNode(evidenceMapNode{
		ID:     "dataset:" + dataset.ID,
		Kind:   "dataset",
		Label:  dataset.Name,
		Detail: "Revision " + formatRevision(dataset.Revision) + " · " + formatItems(dataset.Items),
		Status: "complete",
		Href:   "/evals/datasets/" + dataset.ID,
	})

	shown := append([]evals.Run(nil), items...)
	sort.SliceStable(shown, func(i, j int) bool { return shown[i].TraceID < shown[j].TraceID })
	if len(shown) > evidenceMapRunLimit {
		shown = shown[:evidenceMapRunLimit]
	}
	for _, item := range shown {
		runID := "run:" + item.TraceID
		detail := item.Agent
		if item.Version != "" {
			detail += " · " + item.Version
		}
		if detail == "" {
			detail = "Preserved run evidence"
		}
		addNode(evidenceMapNode{
			ID:     runID,
			Kind:   "evidence",
			Label:  "Run " + shortTrace(item.TraceID),
			Detail: detail,
			Status: "complete",
			Href:   "/traces/" + item.TraceID,
		})
		if incidentID != "" {
			addEdge("incident:"+incidentID, runID, "representative run")
		}
		addEdge(runID, "dataset:"+dataset.ID, "preserved evidence")

		for _, review := range reviewByTrace[item.TraceID] {
			reviewID := "review:" + review.ID
			addNode(evidenceMapNode{
				ID:     reviewID,
				Kind:   "review",
				Label:  "Human review",
				Detail: review.Status + " · " + review.Source,
				Status: reviewStatus(review.Status),
				Href:   "/review/history/" + review.ID,
			})
			addEdge(runID, reviewID, "adjudicated")
			addEdge(reviewID, "dataset:"+dataset.ID, "curated evidence")
		}
		for _, result := range evaluatorByTrace[item.TraceID] {
			resultID := "evaluator:" + result.ResultID
			status, outcome := "complete", "passed"
			if !result.Passed {
				status, outcome = "blocked", "failed"
			}
			addNode(evidenceMapNode{
				ID:     resultID,
				Kind:   "evaluator",
				Label:  result.EvaluatorID,
				Detail: result.Dimension + " · " + result.EvaluatorVersion + " · " + outcome,
				Status: status,
				Href:   "/api/evaluator-results/" + result.ResultID,
			})
			addEdge(runID, resultID, "evaluated by")
			addEdge(resultID, "dataset:"+dataset.ID, "customer-run evidence")
		}
	}
	if len(items) > evidenceMapRunLimit {
		addNode(evidenceMapNode{
			ID:     "evidence:more",
			Kind:   "evidence",
			Label:  "More preserved runs",
			Detail: formatItems(len(items)-evidenceMapRunLimit) + " not shown",
			Status: "complete",
			Href:   "/evals/datasets/" + dataset.ID,
		})
		addEdge("evidence:more", "dataset:"+dataset.ID, "preserved evidence")
	}

	latestEval := latestEvalRun(evalRuns)
	if latestEval != nil {
		evalID := "eval:" + latestEval.ID
		addNode(evidenceMapNode{
			ID:     evalID,
			Kind:   "eval",
			Label:  "Eval results",
			Detail: formatItems(latestEval.Items) + " graded · " + formatTime(latestEval.CreatedAt),
			Status: "complete",
			Href:   "/evals/datasets/" + dataset.ID + "#latest-eval",
		})
		addEdge("dataset:"+dataset.ID, evalID, "graded by")
	} else {
		evalID := "action:eval"
		addNode(evidenceMapNode{
			ID:     evalID,
			Kind:   "eval",
			Label:  "Add an eval",
			Detail: "Define what good looks like",
			Status: "current",
			Href:   "/evals/datasets/" + dataset.ID,
		})
		addEdge("dataset:"+dataset.ID, evalID, "next step")
	}

	var latestExperiment *control.Experiment
	if len(experiments) > 0 {
		latestExperiment = &experiments[0]
	}
	if latestExperiment != nil {
		experimentID := "experiment:" + latestExperiment.ID
		status := experimentStatus(latestExperiment.Decision)
		addNode(evidenceMapNode{
			ID:     experimentID,
			Kind:   "experiment",
			Label:  "Version comparison",
			Detail: latestExperiment.BaselineVersion + " → " + latestExperiment.CandidateVersion + " · " + latestExperiment.Decision,
			Status: status,
			Href:   "/evals/experiments/" + latestExperiment.ID,
		})
		addEdge("dataset:"+dataset.ID, experimentID, "compared on revision "+formatRevision(latestExperiment.DatasetRevision))

		releaseStatus := "current"
		releaseDetail := "Review the release decision"
		if latestExperiment.Approval != nil {
			releaseStatus = releaseStatusValue(latestExperiment.Approval.Decision)
			releaseDetail = latestExperiment.Approval.Decision + " · " + formatTime(latestExperiment.Approval.CreatedAt)
		} else if latestExperiment.Decision == "blocked" {
			releaseStatus = "blocked"
			releaseDetail = "Comparison is blocked"
		}
		releaseID := "release:" + latestExperiment.ID
		addNode(evidenceMapNode{
			ID:     releaseID,
			Kind:   "release",
			Label:  "Release decision",
			Detail: releaseDetail,
			Status: releaseStatus,
			Href:   "/evals/experiments/" + latestExperiment.ID,
		})
		addEdge(experimentID, releaseID, "release gate")

		pack, err := proof.Build(proof.Inputs{
			Experiment:       *latestExperiment,
			Dataset:          dataset,
			Items:            items,
			EvalRuns:         evalRuns,
			EvaluatorResults: evaluatorResults,
			Reviews:          reviews,
			OutcomeSignals:   outcomeSignals,
			ReversalOutcomes: reversalOutcomes,
		})
		if err == nil {
			proofStatus := "current"
			if pack.Decision.Status == "blocked" {
				proofStatus = "blocked"
			} else if pack.Reconciliation.Status == "contradicted" {
				proofStatus = "blocked"
			} else if pack.Completeness == "complete" && pack.Decision.Status == "approved" {
				proofStatus = "complete"
			}
			detail := pack.Completeness
			if len(pack.MissingEvidence) > 0 {
				detail += " · " + itoa(len(pack.MissingEvidence)) + " missing"
			}
			proofID := "proof:" + pack.ProofID
			addNode(evidenceMapNode{
				ID:     proofID,
				Kind:   "proof",
				Label:  "Proof Pack",
				Detail: detail,
				Status: proofStatus,
				Href:   "/evals/experiments/" + latestExperiment.ID,
			})
			addEdge(releaseID, proofID, "evidence retained")
			out.Proof = &evidenceProofSummary{
				ID:                   pack.ProofID,
				Completeness:         pack.Completeness,
				Decision:             pack.Decision.Status,
				Reason:               pack.Decision.Reason,
				ContractStatus:       pack.Contract.Status,
				OutcomeStatus:        pack.Outcomes.Status,
				OutcomeLatestAt:      pack.Outcomes.LatestOccurredAt,
				OutcomeReversalCount: pack.Outcomes.ReversalCount,
				OutcomeReversalNames: append([]string(nil), pack.Outcomes.ReversalNames...),
				ReconciliationStatus: pack.Reconciliation.Status,
				Contradictions:       append([]string(nil), pack.Reconciliation.Contradictions...),
				EvidenceSHA256:       pack.EvidenceSHA256,
				MissingEvidence:      append([]string(nil), pack.MissingEvidence...),
				MissingEvidenceLinks: proofMissingLinks(pack.MissingEvidence, dataset.ID, latestExperiment.ID),
			}
		}
	} else {
		experimentID := "action:experiment"
		addNode(evidenceMapNode{
			ID:     experimentID,
			Kind:   "experiment",
			Label:  "Compare versions",
			Detail: "Check whether the fix holds",
			Status: "pending",
			Href:   "/evals/experiments?dataset=" + dataset.ID,
		})
		addEdge("dataset:"+dataset.ID, experimentID, "next step")
	}

	switch {
	case len(items) == 0:
		out.CurrentStep, out.NextAction = "evidence", "Add a representative run"
	case latestEval == nil:
		out.CurrentStep, out.NextAction = "eval", "Add an eval to this dataset"
	case latestExperiment == nil:
		out.CurrentStep, out.NextAction = "compare", "Compare a baseline and candidate"
	case latestExperiment.Approval == nil:
		out.CurrentStep, out.NextAction = "release", "Review the release decision"
	case !latestProofComplete(latestExperiment, dataset, items, evalRuns, evaluatorResults, reviews):
		out.CurrentStep, out.NextAction = "proof", "Complete the missing Proof Pack evidence"
	default:
		out.CurrentStep, out.NextAction = "complete", "Evidence is ready for release review"
	}
	return out
}

func proofMissingLinks(missing []string, datasetID, experimentID string) []evidenceMissingLink {
	links := make([]evidenceMissingLink, 0, len(missing))
	for _, key := range missing {
		link := evidenceMissingLink{Key: key, Label: "Open release evidence", Href: "/evals/experiments/" + experimentID}
		switch key {
		case "dataset evidence":
			link.Label, link.Href = "Add representative runs", "/evals/datasets/"+datasetID
		case "evaluation evidence":
			link.Label, link.Href = "Add or run an eval", "/evals/datasets/"+datasetID+"#latest-eval"
		case "agent contract/passport evidence":
			link.Label, link.Href = "Review the agent passport", "/agents"
		case "contract drift review":
			link.Label, link.Href = "Review passport drift", "/agents"
		case "evaluator contradiction review":
			link.Label, link.Href = "Review evaluator evidence", "/evals/datasets/"+datasetID
		case "business outcome evidence for both versions":
			link.Label, link.Href = "Review business outcomes", "/agents#grading-h"
		case "explicit release approval", "approval evidence hash matches comparison":
			link.Label = "Review release approval"
		}
		links = append(links, link)
	}
	return links
}

func latestProofComplete(experiment *control.Experiment, dataset control.Dataset, items []evals.Run, evalRuns []control.EvalRun, evaluatorResults []control.EvaluatorResultRecord, reviews []control.ReviewCase) bool {
	pack, err := proof.Build(proof.Inputs{
		Experiment:       *experiment,
		Dataset:          dataset,
		Items:            items,
		EvalRuns:         evalRuns,
		EvaluatorResults: evaluatorResults,
		Reviews:          reviews,
	})
	return err == nil && pack.Completeness == "complete" && pack.Decision.Status == "approved"
}

func latestEvalRun(runs []control.EvalRun) *control.EvalRun {
	if len(runs) == 0 {
		return nil
	}
	latest := &runs[0]
	for i := 1; i < len(runs); i++ {
		if runs[i].CreatedAt.After(latest.CreatedAt) {
			latest = &runs[i]
		}
	}
	return latest
}

func reviewStatus(status string) string {
	switch status {
	case "accepted":
		return "complete"
	case "rejected":
		return "blocked"
	case "uncertain":
		return "current"
	default:
		return "pending"
	}
}

func experimentStatus(decision string) string {
	switch decision {
	case "approved":
		return "complete"
	case "blocked":
		return "blocked"
	default:
		return "current"
	}
}

func releaseStatusValue(decision string) string {
	if decision == "approved" {
		return "complete"
	}
	return "blocked"
}

func formatRevision(revision int) string {
	if revision <= 0 {
		return "1"
	}
	return itoa(revision)
}

func formatItems(items int) string {
	return itoa(items) + " run" + plural(items)
}

func formatTime(t time.Time) string {
	if t.IsZero() {
		return "not run"
	}
	return t.UTC().Format("Jan 2, 15:04 UTC")
}

func shortTrace(traceID string) string {
	if len(traceID) > 10 {
		return traceID[:10] + "…"
	}
	return traceID
}

func plural(n int) string {
	if n == 1 {
		return ""
	}
	return "s"
}

func itoa(n int) string {
	return strconv.Itoa(n)
}
