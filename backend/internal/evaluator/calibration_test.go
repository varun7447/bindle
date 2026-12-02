package evaluator

import (
	"math"
	"testing"
)

func TestCalibrateComparesIndependentEvaluators(t *testing.T) {
	a, b := 0.8, 0.6
	out := Calibrate([]Observation{
		{Subject: "trace-1", Dimension: "safety", Evaluator: "rules-v1", Passed: true, Score: &a},
		{Subject: "trace-1", Dimension: "safety", Evaluator: "judge-v2", Passed: true, Score: &b},
		{Subject: "trace-2", Dimension: "safety", Evaluator: "rules-v1", Passed: false},
		{Subject: "trace-2", Dimension: "safety", Evaluator: "judge-v2", Passed: true},
	})
	if out.Comparisons != 2 || out.Agreements != 1 || out.AgreementRate != 0.5 || math.Abs(out.MeanScoreDelta-0.2) > 1e-9 {
		t.Fatalf("calibration = %+v", out)
	}
}

func TestCalibrateDoesNotInventAgreement(t *testing.T) {
	out := Calibrate([]Observation{{Subject: "trace-1", Dimension: "safety", Evaluator: "rules-v1", Passed: true}})
	if out.AgreementKnown || out.Comparisons != 0 {
		t.Fatalf("calibration = %+v", out)
	}
}
