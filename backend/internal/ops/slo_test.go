package ops

import "testing"

func TestSummarizeSeparatesOperationalEvidenceStates(t *testing.T) {
	summary := Summarize(Counters{
		AcceptedEvents: 95, RejectedEvents: 5,
		AvailableTraces: 97, ExpectedTraces: 100,
		ProofsGenerated: 9, ProofsFailed: 1,
		DelayedEvidence: 2, MissingEvidence: 3, ContradictedEvidence: 1,
	})
	if summary.IngestAcceptance.Value != 0.95 || summary.TraceAvailability.Value != 0.97 || summary.ProofGeneration.Value != 0.9 {
		t.Fatalf("summary = %+v", summary)
	}
	if summary.DelayedEvidence != 2 || summary.MissingEvidence != 3 || summary.ContradictedEvidence != 1 {
		t.Fatalf("evidence states = %+v", summary)
	}
}

func TestEvaluateDoesNotTreatUnknownAsHealthy(t *testing.T) {
	evaluation := Evaluate(Summarize(Counters{}), map[string]Target{
		"ingest_acceptance": {Name: "ingest_acceptance", Min: 0.99},
	})
	if evaluation.Status != "inconclusive" || len(evaluation.Breaches) != 1 {
		t.Fatalf("evaluation = %+v", evaluation)
	}
}

func TestEvaluateReportsBreach(t *testing.T) {
	summary := Summarize(Counters{AcceptedEvents: 90, RejectedEvents: 10})
	evaluation := Evaluate(summary, map[string]Target{
		"ingest_acceptance": {Name: "ingest_acceptance", Min: 0.99},
	})
	if evaluation.Status != "breached" {
		t.Fatalf("evaluation = %+v", evaluation)
	}
}
