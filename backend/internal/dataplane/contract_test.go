package dataplane

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/model"
)

func TestNewEventIsDeterministicAndTenantBound(t *testing.T) {
	steps := []model.Step{
		{TenantID: "tenant-a", TraceID: "trace-b", StepID: "2", Type: model.StepTool},
		{TenantID: "tenant-a", TraceID: "trace-a", StepID: "1", Type: model.StepLLM},
	}
	first, err := NewEvent(steps, SourceOTLP, time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatal(err)
	}
	second, err := NewEvent(steps, SourceOTLP, time.Date(2026, 11, 30, 13, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatal(err)
	}
	if first.IdempotencyKey != second.IdempotencyKey || first.EventID != second.EventID {
		t.Fatal("retry changed the event identity")
	}
	if got, want := first.TraceIDs, []string{"trace-a", "trace-b"}; len(got) != len(want) || got[0] != want[0] || got[1] != want[1] {
		t.Fatalf("trace IDs = %#v, want %#v", got, want)
	}
	if err := first.Validate(); err != nil {
		t.Fatal(err)
	}

	steps[1].TenantID = "tenant-b"
	if _, err := NewEvent(steps, SourceOTLP, time.Now()); err == nil {
		t.Fatal("accepted a cross-tenant batch")
	}
}

func TestContractFixtures(t *testing.T) {
	for _, name := range []string{"otlp-event.json", "connector-event.json"} {
		t.Run(name, func(t *testing.T) {
			b, err := os.ReadFile(filepath.Join("testdata", name))
			if err != nil {
				t.Fatal(err)
			}
			var event Event
			if err := json.Unmarshal(b, &event); err != nil {
				t.Fatal(err)
			}
			if err := event.Validate(); err != nil {
				t.Fatal(err)
			}
		})
	}
}
