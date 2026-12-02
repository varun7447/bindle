package sink

import (
	"context"
	"errors"
	"testing"

	"github.com/bindle-ai/bindle/backend/internal/model"
)

type recordingWriter struct {
	steps []model.Step
}

func (w *recordingWriter) Write(_ context.Context, steps []model.Step) error {
	w.steps = append(w.steps, steps...)
	return nil
}

func TestContractValidatesLocalBatches(t *testing.T) {
	inner := &recordingWriter{}
	s := &Contract{Inner: inner}
	steps := []model.Step{{TenantID: "tenant", TraceID: "trace", StepID: "step"}}
	if err := s.Write(context.Background(), steps); err != nil {
		t.Fatal(err)
	}
	if len(inner.steps) != 1 || inner.steps[0].TenantID != "tenant" {
		t.Fatalf("steps = %#v", inner.steps)
	}
	if err := s.Write(context.Background(), []model.Step{{TenantID: "tenant"}}); err == nil {
		t.Fatal("accepted a step without a trace ID")
	}
}

func TestContractDoesNotHideInnerErrors(t *testing.T) {
	want := errors.New("storage unavailable")
	s := &Contract{Inner: errorWriter{err: want}}
	err := s.Write(context.Background(), []model.Step{{TenantID: "tenant", TraceID: "trace"}})
	if !errors.Is(err, want) {
		t.Fatalf("err = %v, want %v", err, want)
	}
}

type errorWriter struct{ err error }

func (w errorWriter) Write(context.Context, []model.Step) error { return w.err }
