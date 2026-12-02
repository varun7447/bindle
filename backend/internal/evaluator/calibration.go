package evaluator

import "sort"

// Observation is the payload-free part of a stored evaluator result used for
// calibration. It deliberately excludes prompts, outputs and evaluator code.
type Observation struct {
	Subject   string
	Dimension string
	Evaluator string
	Passed    bool
	Score     *float64
}

type Calibration struct {
	Subjects         int     `json:"subjects"`
	Evaluators       int     `json:"evaluators"`
	Comparisons      int     `json:"comparisons"`
	Agreements       int     `json:"agreements"`
	AgreementRate    float64 `json:"agreement_rate"`
	AgreementKnown   bool    `json:"agreement_known"`
	MeanScoreDelta   float64 `json:"mean_score_delta"`
	ScoreComparisons int     `json:"score_comparisons"`
}

// Calibrate compares independent evaluator results for the same subject and
// dimension. It is a diagnostic, not a verdict about which evaluator is
// correct.
func Calibrate(observations []Observation) Calibration {
	type key struct {
		subject, dimension, evaluator string
	}
	unique := map[key]Observation{}
	subjects := map[string]bool{}
	evaluators := map[string]bool{}
	for _, observation := range observations {
		if observation.Subject == "" || observation.Dimension == "" || observation.Evaluator == "" {
			continue
		}
		k := key{observation.Subject, observation.Dimension, observation.Evaluator}
		if _, exists := unique[k]; exists {
			continue
		}
		unique[k] = observation
		subjects[observation.Subject+"|"+observation.Dimension] = true
		evaluators[observation.Evaluator] = true
	}

	groups := map[string][]Observation{}
	for k, observation := range unique {
		groups[k.subject+"|"+k.dimension] = append(groups[k.subject+"|"+k.dimension], observation)
	}
	out := Calibration{Subjects: len(subjects), Evaluators: len(evaluators)}
	for _, group := range groups {
		sort.Slice(group, func(i, j int) bool { return group[i].Evaluator < group[j].Evaluator })
		for i := 0; i < len(group); i++ {
			for j := i + 1; j < len(group); j++ {
				out.Comparisons++
				if group[i].Passed == group[j].Passed {
					out.Agreements++
				}
				if group[i].Score != nil && group[j].Score != nil {
					delta := *group[i].Score - *group[j].Score
					if delta < 0 {
						delta = -delta
					}
					out.MeanScoreDelta += delta
					out.ScoreComparisons++
				}
			}
		}
	}
	if out.Comparisons > 0 {
		out.AgreementKnown = true
		out.AgreementRate = float64(out.Agreements) / float64(out.Comparisons)
	}
	if out.ScoreComparisons > 0 {
		out.MeanScoreDelta /= float64(out.ScoreComparisons)
	}
	return out
}
