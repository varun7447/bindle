// Package ops contains deterministic, storage-neutral operational health
// calculations. Services can feed these counters from their own metrics
// backend without coupling the product contract to a metrics vendor.
package ops

import "fmt"

type Counters struct {
	AcceptedEvents       int64
	RejectedEvents       int64
	AvailableTraces      int64
	ExpectedTraces       int64
	ProofsGenerated      int64
	ProofsFailed         int64
	DelayedEvidence      int64
	MissingEvidence      int64
	ContradictedEvidence int64
}

type Target struct {
	Name string
	Min  float64
}

type Ratio struct {
	Numerator   int64   `json:"numerator"`
	Denominator int64   `json:"denominator"`
	Value       float64 `json:"value"`
	Known       bool    `json:"known"`
}

type Summary struct {
	IngestAcceptance     Ratio `json:"ingest_acceptance"`
	TraceAvailability    Ratio `json:"trace_availability"`
	ProofGeneration      Ratio `json:"proof_generation"`
	DelayedEvidence      int64 `json:"delayed_evidence"`
	MissingEvidence      int64 `json:"missing_evidence"`
	ContradictedEvidence int64 `json:"contradicted_evidence"`
}

type Evaluation struct {
	Status   string   `json:"status"`
	Breaches []string `json:"breaches,omitempty"`
}

func Summarize(c Counters) Summary {
	return Summary{
		IngestAcceptance:     ratio(c.AcceptedEvents, c.AcceptedEvents+c.RejectedEvents),
		TraceAvailability:    ratio(c.AvailableTraces, c.ExpectedTraces),
		ProofGeneration:      ratio(c.ProofsGenerated, c.ProofsGenerated+c.ProofsFailed),
		DelayedEvidence:      c.DelayedEvidence,
		MissingEvidence:      c.MissingEvidence,
		ContradictedEvidence: c.ContradictedEvidence,
	}
}

// Evaluate returns unknown when a denominator is unavailable. Unknown is not
// treated as a pass; it means the operator has insufficient evidence to claim
// the SLO.
func Evaluate(summary Summary, targets map[string]Target) Evaluation {
	out := Evaluation{Status: "pass"}
	checks := []struct {
		name  string
		ratio Ratio
	}{
		{"ingest_acceptance", summary.IngestAcceptance},
		{"trace_availability", summary.TraceAvailability},
		{"proof_generation", summary.ProofGeneration},
	}
	for _, check := range checks {
		target, ok := targets[check.name]
		if !ok {
			continue
		}
		if !check.ratio.Known {
			out.Breaches = append(out.Breaches, fmt.Sprintf("%s:unknown", check.name))
			continue
		}
		if check.ratio.Value < target.Min {
			out.Breaches = append(out.Breaches, fmt.Sprintf("%s:%.4f<%.4f", check.name, check.ratio.Value, target.Min))
		}
	}
	if len(out.Breaches) > 0 {
		out.Status = "inconclusive"
		for _, breach := range out.Breaches {
			if len(breach) > len(":unknown") && breach[len(breach)-len(":unknown"):] != ":unknown" {
				out.Status = "breached"
				break
			}
		}
	}
	return out
}

func ratio(numerator, denominator int64) Ratio {
	if denominator <= 0 {
		return Ratio{Numerator: numerator, Denominator: denominator}
	}
	return Ratio{
		Numerator: numerator, Denominator: denominator,
		Value: float64(numerator) / float64(denominator), Known: true,
	}
}
