package replay

import "testing"

func TestCompareReportsPayloadFreeDivergence(t *testing.T) {
	report := Compare(
		[]Step{{Type: "tool", Name: "lookup", ToolName: "lookup", Status: "success"}},
		[]Step{
			{Type: "tool", Name: "lookup", ToolName: "lookup", Status: "failure"},
			{Type: "tool", Name: "escalate", ToolName: "escalate", Status: "success"},
		},
	)
	if report.Matched || len(report.Divergences) != 2 {
		t.Fatalf("report = %+v", report)
	}
	if report.Divergences[0].Kind != "step_changed" || report.Divergences[1].Kind != "step_added" {
		t.Fatalf("divergences = %+v", report.Divergences)
	}
}

func TestCompareIdenticalTrajectories(t *testing.T) {
	steps := []Step{{Type: "llm", Name: "respond", Status: "success"}}
	report := Compare(steps, steps)
	if !report.Matched || len(report.Divergences) != 0 {
		t.Fatalf("report = %+v", report)
	}
}
