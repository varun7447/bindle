package proof

import (
	"testing"

	"github.com/bindle-ai/bindle/backend/internal/replay"
)

func TestEpisodePackIsDeterministicAndPayloadFree(t *testing.T) {
	pack, err := Build(sampleInputs())
	if err != nil {
		t.Fatal(err)
	}
	episode, err := BuildEpisode(pack)
	if err != nil {
		t.Fatal(err)
	}
	if err := VerifyEpisode(episode); err != nil {
		t.Fatal(err)
	}
	if episode.Reproduction.Reference == "" || episode.Verification.EvidenceSHA256 != pack.EvidenceSHA256 {
		t.Fatalf("episode = %+v", episode)
	}
	if len(episode.FailureAttribution) != 0 {
		t.Fatalf("complete pack unexpectedly has failures: %+v", episode.FailureAttribution)
	}
	again, err := BuildEpisode(pack)
	if err != nil {
		t.Fatal(err)
	}
	if episode.EpisodeID != again.EpisodeID {
		t.Fatalf("episode changed between builds: %s %s", episode.EpisodeID, again.EpisodeID)
	}
}

func TestEpisodePackAttributesMissingEvidence(t *testing.T) {
	input := sampleInputs()
	input.Experiment.Approval = nil
	input.Experiment.Baseline.OutcomeRuns = 0
	pack, err := Build(input)
	if err != nil {
		t.Fatal(err)
	}
	episode, err := BuildEpisode(pack)
	if err != nil {
		t.Fatal(err)
	}
	if len(episode.FailureAttribution) == 0 {
		t.Fatal("expected missing evidence attribution")
	}
}

func TestVerifyEpisodeRejectsTampering(t *testing.T) {
	episode, err := BuildEpisode(mustBuildSamplePack(t))
	if err != nil {
		t.Fatal(err)
	}
	episode.Trajectory.Comparison = "blocked"
	if err := VerifyEpisode(episode); err == nil {
		t.Fatal("accepted tampered episode")
	}
}

func TestEpisodePackCanBindReplayDivergence(t *testing.T) {
	episode, err := BuildEpisode(mustBuildSamplePack(t))
	if err != nil {
		t.Fatal(err)
	}
	report := replay.Compare(
		[]replay.Step{{Type: "tool", Name: "lookup", Status: "success"}},
		[]replay.Step{{Type: "tool", Name: "escalate", Status: "success"}},
	)
	bound, err := AttachReplay(episode, report)
	if err != nil {
		t.Fatal(err)
	}
	if bound.Replay == nil || bound.Replay.Matched || bound.EpisodeID == episode.EpisodeID {
		t.Fatalf("bound episode = %+v", bound)
	}
	if err := VerifyEpisode(bound); err != nil {
		t.Fatal(err)
	}
}

func mustBuildSamplePack(t *testing.T) Pack {
	t.Helper()
	pack, err := Build(sampleInputs())
	if err != nil {
		t.Fatal(err)
	}
	return pack
}
