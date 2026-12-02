// Package replay compares redacted trajectory summaries without retaining
// prompts, outputs or tool arguments.
package replay

import "fmt"

const SchemaV1 = "bindle.replay-report/v1"

type Step struct {
	Type     string `json:"type"`
	Name     string `json:"name"`
	ToolName string `json:"tool_name,omitempty"`
	Status   string `json:"status,omitempty"`
}

type Divergence struct {
	Index    int    `json:"index"`
	Kind     string `json:"kind"`
	Expected Step   `json:"expected,omitempty"`
	Actual   Step   `json:"actual,omitempty"`
	Reason   string `json:"reason"`
}

type Report struct {
	Schema        string       `json:"schema"`
	Matched       bool         `json:"matched"`
	ExpectedSteps int          `json:"expected_steps"`
	ActualSteps   int          `json:"actual_steps"`
	Divergences   []Divergence `json:"divergences,omitempty"`
}

func Compare(expected, actual []Step) Report {
	report := Report{
		Schema: SchemaV1, Matched: true,
		ExpectedSteps: len(expected), ActualSteps: len(actual),
	}
	limit := len(expected)
	if len(actual) > limit {
		limit = len(actual)
	}
	for i := 0; i < limit; i++ {
		switch {
		case i >= len(expected):
			report.Matched = false
			report.Divergences = append(report.Divergences, Divergence{
				Index: i, Kind: "step_added", Actual: actual[i],
				Reason: "replay produced an additional step",
			})
		case i >= len(actual):
			report.Matched = false
			report.Divergences = append(report.Divergences, Divergence{
				Index: i, Kind: "step_removed", Expected: expected[i],
				Reason: "replay omitted an expected step",
			})
		case expected[i] != actual[i]:
			report.Matched = false
			report.Divergences = append(report.Divergences, Divergence{
				Index: i, Kind: "step_changed", Expected: expected[i], Actual: actual[i],
				Reason: fmt.Sprintf("expected %s/%s, got %s/%s", expected[i].Type, expected[i].Name, actual[i].Type, actual[i].Name),
			})
		}
	}
	return report
}
