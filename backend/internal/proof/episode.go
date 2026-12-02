package proof

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"

	"github.com/bindle-ai/bindle/backend/internal/replay"
)

const EpisodeSchemaV1 = "bindle.episode/v1"

// EpisodePack is a payload-free incident and release artifact. It points to
// the dataset and source traces that can reproduce the episode, but never
// copies prompts, model outputs, tool arguments or business payloads.
type EpisodePack struct {
	Schema             string               `json:"schema"`
	EpisodeID          string               `json:"episode_id"`
	ProofID            string               `json:"proof_id"`
	SourceTraces       []string             `json:"source_traces"`
	Reproduction       ReproductionEvidence `json:"reproduction"`
	Trajectory         TrajectoryEvidence   `json:"trajectory"`
	FailureAttribution []FailureAttribution `json:"failure_attribution,omitempty"`
	Permission         PermissionEvidence   `json:"permission"`
	Verification       VerificationReport   `json:"verification"`
	Replay             *replay.Report       `json:"replay,omitempty"`
}

type ReproductionEvidence struct {
	DatasetID       string `json:"dataset_id"`
	DatasetRevision int    `json:"dataset_revision"`
	Items           int    `json:"items"`
	Reference       string `json:"reference"`
}

type TrajectoryEvidence struct {
	Evaluations      int    `json:"evaluations"`
	EvaluatorResults int    `json:"evaluator_results"`
	ReviewCases      int    `json:"review_cases"`
	Comparison       string `json:"comparison"`
	OutcomeStatus    string `json:"outcome_status"`
	Reconciliation   string `json:"reconciliation"`
}

type FailureAttribution struct {
	Category string `json:"category"`
	Evidence string `json:"evidence"`
}

type PermissionEvidence struct {
	ContractStatus string `json:"contract_status"`
	DriftRuns      int    `json:"drift_runs"`
	ApprovalStatus string `json:"approval_status"`
	ApprovedBy     string `json:"approved_by,omitempty"`
}

type VerificationReport struct {
	ProofVerified  bool   `json:"proof_verified"`
	EvidenceSHA256 string `json:"evidence_sha256"`
	Completeness   string `json:"completeness"`
	Decision       string `json:"decision"`
}

// AttachReplay returns a new Episode Pack whose identity includes the
// payload-free replay comparison report.
func AttachReplay(episode EpisodePack, report replay.Report) (EpisodePack, error) {
	if err := VerifyEpisode(episode); err != nil {
		return EpisodePack{}, err
	}
	if report.Schema == "" {
		report.Schema = replay.SchemaV1
	}
	episode.Replay = &report
	hash, err := hashEpisode(episode)
	if err != nil {
		return EpisodePack{}, err
	}
	episode.EpisodeID = "episode_" + hash[:20]
	return episode, nil
}

// BuildEpisode derives a deterministic, payload-free Episode Pack from a
// verified Proof Pack.
func BuildEpisode(pack Pack) (EpisodePack, error) {
	if err := Verify(pack); err != nil {
		return EpisodePack{}, err
	}
	failures := make([]FailureAttribution, 0, len(pack.MissingEvidence)+len(pack.Reconciliation.Contradictions))
	for _, missing := range pack.MissingEvidence {
		failures = append(failures, FailureAttribution{
			Category: classifyEvidence(missing),
			Evidence: "missing: " + missing,
		})
	}
	for _, contradiction := range pack.Reconciliation.Contradictions {
		failures = append(failures, FailureAttribution{
			Category: classifyEvidence(contradiction),
			Evidence: "contradiction: " + contradiction,
		})
	}
	sort.Slice(failures, func(i, j int) bool {
		if failures[i].Category == failures[j].Category {
			return failures[i].Evidence < failures[j].Evidence
		}
		return failures[i].Category < failures[j].Category
	})
	episode := EpisodePack{
		Schema:       EpisodeSchemaV1,
		ProofID:      pack.ProofID,
		SourceTraces: append([]string(nil), pack.SourceTraces...),
		Reproduction: ReproductionEvidence{
			DatasetID: pack.Dataset.ID, DatasetRevision: pack.Dataset.Revision,
			Items:     pack.Dataset.Items,
			Reference: fmt.Sprintf("bindle://dataset/%s/revision/%d", pack.Dataset.ID, pack.Dataset.Revision),
		},
		Trajectory: TrajectoryEvidence{
			Evaluations: len(pack.Evaluations), EvaluatorResults: len(pack.EvaluatorResults),
			ReviewCases: pack.Reviews.Cases, Comparison: pack.Comparison.Decision,
			OutcomeStatus: pack.Outcomes.Status, Reconciliation: pack.Reconciliation.Status,
		},
		FailureAttribution: failures,
		Permission: PermissionEvidence{
			ContractStatus: pack.Contract.Status, DriftRuns: pack.Contract.DriftRuns,
			ApprovalStatus: pack.Decision.Status, ApprovedBy: pack.Decision.ApprovedBy,
		},
		Verification: VerificationReport{
			ProofVerified: true, EvidenceSHA256: pack.EvidenceSHA256,
			Completeness: pack.Completeness, Decision: pack.Decision.Status,
		},
	}
	hash, err := hashEpisode(episode)
	if err != nil {
		return EpisodePack{}, err
	}
	episode.EpisodeID = "episode_" + hash[:20]
	return episode, nil
}

func VerifyEpisode(episode EpisodePack) error {
	if episode.Schema != EpisodeSchemaV1 {
		return fmt.Errorf("proof: unsupported episode schema %q", episode.Schema)
	}
	if episode.ProofID == "" || len(episode.Verification.EvidenceSHA256) != 64 {
		return errors.New("proof: incomplete episode pack")
	}
	if !episode.Verification.ProofVerified {
		return errors.New("proof: episode does not contain verified proof evidence")
	}
	if !strings.HasPrefix(episode.EpisodeID, "episode_") || len(episode.EpisodeID) != 28 {
		return errors.New("proof: invalid episode ID")
	}
	hash, err := hashEpisode(episode)
	if err != nil {
		return err
	}
	if episode.EpisodeID != "episode_"+hash[:20] {
		return errors.New("proof: episode ID does not match evidence")
	}
	return nil
}

func hashEpisode(episode EpisodePack) (string, error) {
	copy := episode
	copy.EpisodeID = ""
	body, err := json.Marshal(copy)
	if err != nil {
		return "", fmt.Errorf("proof: canonicalize episode: %w", err)
	}
	sum := sha256.Sum256(body)
	return hex.EncodeToString(sum[:]), nil
}

func classifyEvidence(value string) string {
	value = strings.ToLower(value)
	switch {
	case strings.Contains(value, "outcome"), strings.Contains(value, "reversal"):
		return "business_outcome"
	case strings.Contains(value, "contract"), strings.Contains(value, "passport"):
		return "permission_contract"
	case strings.Contains(value, "eval"), strings.Contains(value, "evaluator"):
		return "evaluation"
	case strings.Contains(value, "approval"):
		return "release_approval"
	case strings.Contains(value, "dataset"), strings.Contains(value, "trace"):
		return "reproduction"
	default:
		return "evidence"
	}
}
