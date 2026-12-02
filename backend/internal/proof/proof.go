// Package proof builds and verifies deterministic, payload-free Proof Packs.
// It consumes existing control-plane evidence and never runs a model.
package proof

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/evals"
	"github.com/bindle-ai/bindle/backend/internal/outcomes"
)

const SchemaV1 = "bindle.proof/v1"

type Pack struct {
	Schema           string                 `json:"schema"`
	ProofID          string                 `json:"proof_id"`
	SourceTraces     []string               `json:"source_traces"`
	Dataset          DatasetEvidence        `json:"dataset"`
	Evaluations      []Evaluation           `json:"evaluations"`
	EvaluatorResults []EvaluatorEvidence    `json:"evaluator_results,omitempty"`
	Reviews          ReviewEvidence         `json:"reviews"`
	Contract         ContractEvidence       `json:"contract"`
	Outcomes         OutcomeEvidence        `json:"outcomes"`
	Reconciliation   ReconciliationEvidence `json:"reconciliation"`
	Comparison       ComparisonEvidence     `json:"comparison"`
	Decision         DecisionEvidence       `json:"decision"`
	Completeness     string                 `json:"completeness"`
	MissingEvidence  []string               `json:"missing_evidence"`
	EvidenceSHA256   string                 `json:"evidence_sha256"`
}

type DatasetEvidence struct {
	ID       string `json:"id"`
	Revision int    `json:"revision"`
	Items    int    `json:"items"`
}

type Evaluation struct {
	ID       string        `json:"id"`
	Items    int           `json:"items"`
	Tallies  []evals.Tally `json:"tallies"`
	Failures int           `json:"failures"`
}

// EvaluatorEvidence is the non-payload provenance of a customer-run
// evaluator result. The signed result remains retrievable by ResultID; a
// Proof Pack carries only the facts needed to show what was attached.
type EvaluatorEvidence struct {
	ResultID         string   `json:"result_id"`
	EvaluatorID      string   `json:"evaluator_id"`
	EvaluatorVersion string   `json:"evaluator_version"`
	Dimension        string   `json:"dimension"`
	Subject          string   `json:"subject"`
	Passed           bool     `json:"passed"`
	Score            *float64 `json:"score,omitempty"`
	Digest           string   `json:"digest"`
	EvidenceSHA256   string   `json:"evidence_sha256"`
}

type ReviewEvidence struct {
	Cases     int `json:"cases"`
	Accepted  int `json:"accepted"`
	Rejected  int `json:"rejected"`
	Uncertain int `json:"uncertain"`
}

type ContractEvidence struct {
	Status    string `json:"status"`
	DriftRuns int    `json:"drift_runs"`
}

type OutcomeEvidence struct {
	Status               string   `json:"status"`
	BaselineRuns         int      `json:"baseline_runs"`
	BaselineSuccessRate  float64  `json:"baseline_success_rate"`
	CandidateRuns        int      `json:"candidate_runs"`
	CandidateSuccessRate float64  `json:"candidate_success_rate"`
	LatestOccurredAt     string   `json:"latest_occurred_at,omitempty"`
	ReversalCount        int      `json:"reversal_count,omitempty"`
	ReversalNames        []string `json:"reversal_names,omitempty"`
}

type ReconciliationEvidence struct {
	Status         string   `json:"status"`
	Contradictions []string `json:"contradictions,omitempty"`
}

type ComparisonEvidence struct {
	ExperimentID     string                    `json:"experiment_id"`
	DatasetRevision  int                       `json:"dataset_revision"`
	BaselineVersion  string                    `json:"baseline_version"`
	CandidateVersion string                    `json:"candidate_version"`
	Decision         string                    `json:"decision"`
	Reason           string                    `json:"reason"`
	EvidenceSHA256   string                    `json:"evidence_sha256"`
	Baseline         control.ExperimentMetrics `json:"baseline"`
	Candidate        control.ExperimentMetrics `json:"candidate"`
}

type DecisionEvidence struct {
	Status     string `json:"status"`
	Reason     string `json:"reason"`
	ApprovedBy string `json:"approved_by,omitempty"`
}

type Inputs struct {
	Experiment        control.Experiment
	Dataset           control.Dataset
	Items             []evals.Run
	EvalRuns          []control.EvalRun
	EvaluatorResults  []control.EvaluatorResultRecord
	Reviews           []control.ReviewCase
	ContractAvailable bool
	OutcomeSignals    map[string][]outcomes.MatchedOutcome
	ReversalOutcomes  []string
}

// Policy describes deterministic evidence requirements for a release gate.
// It never infers a pass from absent evidence.
type Policy struct {
	RequireEvaluations    bool `json:"require_evaluations,omitempty"`
	RequireContract       bool `json:"require_contract,omitempty"`
	RequireOutcomes       bool `json:"require_outcomes,omitempty"`
	RequireApproval       bool `json:"require_approval,omitempty"`
	RequireNoDrift        bool `json:"require_no_drift,omitempty"`
	RequireProcessSafety  bool `json:"require_process_safety,omitempty"`
	RequireRecoverability bool `json:"require_recoverability,omitempty"`
}

const PolicySchemaV1 = "bindle.proof-policy/v1"

// PolicyProfile is a versioned, repository-friendly release policy. It keeps
// the release requirements separate from an individual Proof Pack so the same
// deterministic gate can be applied locally and in CI.
type PolicyProfile struct {
	Schema string `json:"schema"`
	Name   string `json:"name"`
	Rules  Policy `json:"rules"`
}

type PolicyFailure struct {
	Rule   string `json:"rule"`
	Reason string `json:"reason"`
}

// PolicyFailures evaluates the additional, research-derived process rules
// against an already verified Proof Pack.
func PolicyFailures(pack Pack, policy Policy) []PolicyFailure {
	failures := []PolicyFailure{}
	add := func(rule, reason string) {
		failures = append(failures, PolicyFailure{Rule: rule, Reason: reason})
	}
	if policy.RequireEvaluations && len(pack.Evaluations) == 0 && len(pack.EvaluatorResults) == 0 {
		add("evaluations", "evaluation evidence is required")
	}
	if policy.RequireContract && pack.Contract.Status != "complete" {
		add("contract", "complete contract evidence is required")
	}
	if policy.RequireOutcomes && pack.Outcomes.Status != "observed" {
		add("outcomes", "observed business outcomes are required")
	}
	if policy.RequireApproval && (pack.Decision.Status != "approved" || pack.Decision.ApprovedBy == "") {
		add("approval", "an explicitly approved decision with an approver is required")
	}
	if policy.RequireNoDrift && (pack.Contract.DriftRuns > 0 || pack.Contract.Status != "complete") {
		add("no_drift", "contract drift must be absent and contract evidence complete")
	}
	if policy.RequireProcessSafety {
		if pack.Contract.Status != "complete" || pack.Contract.DriftRuns > 0 {
			add("process_safety", "complete, drift-free contract evidence is required")
		}
		if pack.Reconciliation.Status == "contradicted" {
			add("process_safety", "contradictory evidence must be reviewed")
		}
		if !hasPassedDimension(pack, "safety") {
			add("process_safety", "a passing customer-run safety evaluation is required")
		}
	}
	if policy.RequireRecoverability && !hasPassedDimension(pack, "recoverability") {
		add("recoverability", "a passing customer-run recoverability evaluation is required")
	}
	sort.Slice(failures, func(i, j int) bool { return failures[i].Rule < failures[j].Rule })
	return failures
}

func hasPassedDimension(pack Pack, dimension string) bool {
	for _, result := range pack.EvaluatorResults {
		if result.Dimension == dimension && result.Passed {
			return true
		}
	}
	return false
}

// Build creates a deterministic Proof Pack. It intentionally treats missing
// contract, outcome or approval evidence as incomplete, even if an
// experiment's comparison itself was approved.
func Build(in Inputs) (Pack, error) {
	if in.Experiment.ID == "" || in.Dataset.ID == "" || in.Experiment.DatasetID != in.Dataset.ID {
		return Pack{}, errors.New("proof: experiment and dataset do not match")
	}
	traceSet := map[string]struct{}{}
	for _, item := range in.Items {
		if item.TraceID != "" {
			traceSet[item.TraceID] = struct{}{}
		}
	}
	traces := make([]string, 0, len(traceSet))
	for traceID := range traceSet {
		traces = append(traces, traceID)
	}
	sort.Strings(traces)

	evalsOut := make([]Evaluation, 0, len(in.EvalRuns))
	for _, run := range in.EvalRuns {
		evalsOut = append(evalsOut, Evaluation{
			ID: run.ID, Items: run.Items, Tallies: append([]evals.Tally(nil), run.Tallies...), Failures: len(run.Failures),
		})
	}
	sort.Slice(evalsOut, func(i, j int) bool { return evalsOut[i].ID < evalsOut[j].ID })

	evaluatorOut := make([]EvaluatorEvidence, 0, len(in.EvaluatorResults))
	for _, result := range in.EvaluatorResults {
		subject := result.TraceID
		if result.DatasetItemID != "" {
			subject = result.DatasetItemID
		}
		evaluatorOut = append(evaluatorOut, EvaluatorEvidence{
			ResultID: result.ResultID, EvaluatorID: result.EvaluatorID,
			EvaluatorVersion: result.EvaluatorVersion, Dimension: result.Dimension, Subject: subject,
			Passed: result.Passed, Score: result.Score, Digest: result.Digest,
			EvidenceSHA256: result.EvidenceSHA256,
		})
	}
	sort.Slice(evaluatorOut, func(i, j int) bool { return evaluatorOut[i].ResultID < evaluatorOut[j].ResultID })

	reviews := ReviewEvidence{}
	for _, review := range in.Reviews {
		if _, ok := traceSet[review.TraceID]; !ok {
			continue
		}
		reviews.Cases++
		switch review.Status {
		case "accepted":
			reviews.Accepted++
		case "rejected":
			reviews.Rejected++
		case "uncertain":
			reviews.Uncertain++
		}
	}

	contractDrift := in.Experiment.Baseline.ContractDriftRuns + in.Experiment.Candidate.ContractDriftRuns
	contract := ContractEvidence{Status: "missing", DriftRuns: contractDrift}
	if in.ContractAvailable {
		contract.Status = "complete"
	}
	if contractDrift > 0 {
		contract.Status = "drift_observed"
	}
	outcomes := OutcomeEvidence{
		Status:               "missing",
		BaselineRuns:         in.Experiment.Baseline.OutcomeRuns,
		BaselineSuccessRate:  in.Experiment.Baseline.OutcomeSuccessRate,
		CandidateRuns:        in.Experiment.Candidate.OutcomeRuns,
		CandidateSuccessRate: in.Experiment.Candidate.OutcomeSuccessRate,
	}
	reversalNames := map[string]struct{}{}
	reversalSet := map[string]struct{}{}
	for _, name := range in.ReversalOutcomes {
		reversalSet[name] = struct{}{}
	}
	var latestOutcome time.Time
	for _, signals := range in.OutcomeSignals {
		for _, signal := range signals {
			if signal.OccurredAt.After(latestOutcome) {
				latestOutcome = signal.OccurredAt
			}
			if _, ok := reversalSet[signal.Name]; ok {
				outcomes.ReversalCount++
				reversalNames[signal.Name] = struct{}{}
			}
		}
	}
	if !latestOutcome.IsZero() {
		outcomes.LatestOccurredAt = latestOutcome.UTC().Format(time.RFC3339)
	}
	for name := range reversalNames {
		outcomes.ReversalNames = append(outcomes.ReversalNames, name)
	}
	sort.Strings(outcomes.ReversalNames)
	if outcomes.BaselineRuns > 0 && outcomes.CandidateRuns > 0 {
		outcomes.Status = "observed"
	}
	if outcomes.ReversalCount > 0 {
		outcomes.Status = "reversed"
	}

	missing := []string{}
	if in.Dataset.Items == 0 || len(traces) == 0 {
		missing = append(missing, "dataset evidence")
	}
	if len(evalsOut) == 0 {
		missing = append(missing, "evaluation evidence")
	}
	if contract.Status == "missing" {
		missing = append(missing, "agent contract/passport evidence")
	}
	if contractDrift > 0 {
		missing = append(missing, "contract drift review")
	}
	contradictions := []string{}
	for _, result := range evaluatorOut {
		if !result.Passed {
			contradictions = append(contradictions, "evaluator "+result.EvaluatorID+" failed ("+result.Dimension+")")
		}
	}
	for _, name := range outcomes.ReversalNames {
		contradictions = append(contradictions, "business outcome reversal: "+name)
	}
	sort.Strings(contradictions)
	if len(contradictions) > 0 {
		missing = append(missing, "evaluator contradiction review")
	}
	if outcomes.Status == "missing" {
		missing = append(missing, "business outcome evidence for both versions")
	}
	if in.Experiment.Approval == nil {
		missing = append(missing, "explicit release approval")
	} else if in.Experiment.Approval.EvidenceSHA256 != in.Experiment.EvidenceSHA256 {
		missing = append(missing, "approval evidence hash matches comparison")
	}

	decision := DecisionEvidence{Status: "inconclusive", Reason: "proof is incomplete"}
	if in.Experiment.Decision == "blocked" {
		decision = DecisionEvidence{Status: "blocked", Reason: in.Experiment.Reason}
	} else if in.Experiment.Approval != nil && in.Experiment.Approval.Decision == "blocked" {
		decision = DecisionEvidence{Status: "blocked", Reason: in.Experiment.Approval.Comment}
	} else if len(missing) == 0 && in.Experiment.Decision == "approved" &&
		in.Experiment.Approval != nil && in.Experiment.Approval.Decision == "approved" {
		decision = DecisionEvidence{
			Status: "approved", Reason: "all required evidence passed",
			ApprovedBy: in.Experiment.Approval.ApprovedBy,
		}
	} else if len(missing) > 0 {
		decision.Reason = "missing evidence: " + joinEvidence(missing)
	}

	reconciliation := ReconciliationEvidence{Status: "clear"}
	if len(contradictions) > 0 {
		reconciliation.Status = "contradicted"
		reconciliation.Contradictions = contradictions
	} else if outcomes.Status == "missing" || contractDrift > 0 {
		reconciliation.Status = "pending"
	}
	completeness := "complete"
	if len(missing) > 0 {
		completeness = "partial"
	}
	pack := Pack{
		Schema: SchemaV1, SourceTraces: traces,
		Dataset:     DatasetEvidence{ID: in.Dataset.ID, Revision: in.Dataset.Revision, Items: in.Dataset.Items},
		Evaluations: evalsOut, EvaluatorResults: evaluatorOut, Reviews: reviews, Contract: contract, Outcomes: outcomes,
		Reconciliation: reconciliation,
		Comparison: ComparisonEvidence{
			ExperimentID: in.Experiment.ID, DatasetRevision: in.Experiment.DatasetRevision,
			BaselineVersion: in.Experiment.BaselineVersion, CandidateVersion: in.Experiment.CandidateVersion,
			Decision: in.Experiment.Decision, Reason: in.Experiment.Reason,
			EvidenceSHA256: in.Experiment.EvidenceSHA256, Baseline: in.Experiment.Baseline, Candidate: in.Experiment.Candidate,
		},
		Decision: decision, Completeness: completeness, MissingEvidence: missing,
	}
	hash, err := hashPack(pack)
	if err != nil {
		return Pack{}, err
	}
	pack.EvidenceSHA256 = hash
	pack.ProofID = "proof_" + hash[:20]
	return pack, nil
}

func Verify(pack Pack) error {
	if pack.Schema != SchemaV1 {
		return fmt.Errorf("proof: unsupported schema %q", pack.Schema)
	}
	if len(pack.EvidenceSHA256) != 64 {
		return errors.New("proof: invalid evidence hash")
	}
	hash, err := hashPack(pack)
	if err != nil {
		return err
	}
	if hash != pack.EvidenceSHA256 {
		return errors.New("proof: evidence hash does not match pack")
	}
	if pack.ProofID != "proof_"+hash[:20] {
		return errors.New("proof: proof ID does not match evidence hash")
	}
	if pack.Decision.Status == "approved" && pack.Completeness != "complete" {
		return errors.New("proof: incomplete pack cannot be approved")
	}
	return nil
}

func hashPack(pack Pack) (string, error) {
	copy := pack
	copy.ProofID = ""
	copy.EvidenceSHA256 = ""
	b, err := json.Marshal(copy)
	if err != nil {
		return "", fmt.Errorf("proof: canonicalize pack: %w", err)
	}
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:]), nil
}

func joinEvidence(values []string) string {
	out := ""
	for i, value := range values {
		if i > 0 {
			out += ", "
		}
		out += value
	}
	return out
}
