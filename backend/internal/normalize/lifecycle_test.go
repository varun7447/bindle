package normalize

import (
	"strings"
	"testing"

	"github.com/bindle-ai/bindle/backend/internal/lifecycle"
	"github.com/bindle-ai/bindle/backend/internal/model"
)

func TestLifecycleEventsOnlyPromoteValidEvents(t *testing.T) {
	events := LifecycleEvents(model.Span{
		TraceID: strings.Repeat("a", 32),
		Events: []model.Event{
			{Name: "bindle.execution.lifecycle", Attributes: map[string]any{
				"bindle.lifecycle.state":  "waiting_for_approval",
				"bindle.lifecycle.reason": "needs human review",
				"bindle.lifecycle.ref":    strings.Repeat("r", 300),
			}},
			{Name: "bindle.execution.lifecycle", Attributes: map[string]any{
				"bindle.lifecycle.state": "not-a-state",
			}},
			{Name: "exception", Attributes: map[string]any{}},
		},
	})
	if len(events) != 1 || events[0].State != lifecycle.WaitingForApproval {
		t.Fatalf("events = %+v", events)
	}
	if len(events[0].Reason) == 0 || len(events[0].Ref) != 256 {
		t.Fatalf("event fields were not bounded: %+v", events[0])
	}
}
