package normalize

import (
	"strings"
	"testing"

	"github.com/bindle-ai/bindle/backend/internal/model"
)

func TestApprovalRequestEventsRequireTitle(t *testing.T) {
	events := ApprovalRequestEvents(model.Span{
		TraceID: strings.Repeat("a", 32),
		Events: []model.Event{
			{Name: "bindle.execution.approval_requested", Attributes: map[string]any{
				"bindle.approval.title":  "Approve refund",
				"bindle.approval.reason": "high value",
				"bindle.approval.ref":    "req-1",
			}},
			{Name: "bindle.execution.approval_requested", Attributes: map[string]any{}},
		},
	})
	if len(events) != 1 || events[0].Title != "Approve refund" || events[0].Ref != "req-1" {
		t.Fatalf("events = %+v", events)
	}
}
