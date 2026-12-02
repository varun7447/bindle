// Package dataplane defines the versioned contract exchanged between Bindle's
// ingest, stream and storage components. It is intentionally internal: the
// public SDK and OTLP wire protocols do not change when this contract evolves.
package dataplane

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/model"
)

const (
	SchemaV1 = "bindle.data.v1"

	SourceOTLP       = "otlp"
	SourceConnector  = "connector"
	SourceOutcome    = "outcome"
	SourceEvaluation = "evaluation"

	RedactionComplete = "complete"
	RedactionPartial  = "partial"

	DeliveryAtLeastOnce = "at_least_once"
)

// Event is the internal, normalized data-plane envelope. TenantID is assigned
// after authentication at the ingest edge; it is never accepted from OTLP,
// connector or outcome payloads.
type Event struct {
	Schema         string       `json:"schema"`
	TenantID       string       `json:"tenant_id"`
	EventID        string       `json:"event_id"`
	TraceIDs       []string     `json:"trace_ids"`
	OccurredAt     time.Time    `json:"occurred_at"`
	ReceivedAt     time.Time    `json:"received_at"`
	Source         string       `json:"source"`
	Redaction      string       `json:"redaction"`
	Delivery       string       `json:"delivery"`
	IdempotencyKey string       `json:"idempotency_key"`
	PayloadRef     string       `json:"payload_ref,omitempty"`
	Steps          []model.Step `json:"steps"`
}

// NewEvent creates a contract event from already-normalized and redacted
// steps. The timestamp is injected by the local writer or stream producer.
func NewEvent(steps []model.Step, source string, receivedAt time.Time) (Event, error) {
	if len(steps) == 0 {
		return Event{}, errors.New("dataplane: event has no steps")
	}
	if receivedAt.IsZero() {
		return Event{}, errors.New("dataplane: received_at is required")
	}

	tenant := steps[0].TenantID
	if tenant == "" {
		return Event{}, errors.New("dataplane: tenant is required")
	}
	traceSet := make(map[string]struct{}, len(steps))
	var occurredAt time.Time
	for _, step := range steps {
		if step.TenantID != tenant {
			return Event{}, errors.New("dataplane: steps cross tenant boundary")
		}
		if step.TraceID == "" {
			return Event{}, errors.New("dataplane: step trace_id is required")
		}
		traceSet[step.TraceID] = struct{}{}
		if step.StartUnixNano > 0 {
			t := time.Unix(0, int64(step.StartUnixNano)).UTC()
			if occurredAt.IsZero() || t.Before(occurredAt) {
				occurredAt = t
			}
		}
	}
	if occurredAt.IsZero() {
		occurredAt = receivedAt.UTC()
	}

	traceIDs := make([]string, 0, len(traceSet))
	for traceID := range traceSet {
		traceIDs = append(traceIDs, traceID)
	}
	sort.Strings(traceIDs)

	key, err := idempotencyKey(tenant, steps)
	if err != nil {
		return Event{}, err
	}
	return Event{
		Schema:         SchemaV1,
		TenantID:       tenant,
		EventID:        "evt_" + key[:32],
		TraceIDs:       traceIDs,
		OccurredAt:     occurredAt.UTC(),
		ReceivedAt:     receivedAt.UTC(),
		Source:         source,
		Redaction:      RedactionComplete,
		Delivery:       DeliveryAtLeastOnce,
		IdempotencyKey: key,
		Steps:          steps,
	}, nil
}

// Validate checks the contract and the tenant boundary. It deliberately does
// not require event IDs to be recomputed: replayed records may have been
// produced by an older writer, while NewEvent always creates deterministic
// IDs for new records.
func (e Event) Validate() error {
	if e.Schema != SchemaV1 {
		return fmt.Errorf("dataplane: unsupported schema %q", e.Schema)
	}
	if e.TenantID == "" || e.EventID == "" || e.IdempotencyKey == "" {
		return errors.New("dataplane: tenant, event_id and idempotency_key are required")
	}
	if e.OccurredAt.IsZero() || e.ReceivedAt.IsZero() {
		return errors.New("dataplane: occurred_at and received_at are required")
	}
	if e.Source != SourceOTLP && e.Source != SourceConnector &&
		e.Source != SourceOutcome && e.Source != SourceEvaluation {
		return fmt.Errorf("dataplane: unsupported source %q", e.Source)
	}
	if e.Redaction != RedactionComplete && e.Redaction != RedactionPartial {
		return fmt.Errorf("dataplane: unsupported redaction state %q", e.Redaction)
	}
	if e.Delivery != DeliveryAtLeastOnce {
		return fmt.Errorf("dataplane: unsupported delivery %q", e.Delivery)
	}
	if len(e.Steps) == 0 {
		return errors.New("dataplane: event has no steps")
	}

	actualTraces := make(map[string]struct{}, len(e.Steps))
	for _, step := range e.Steps {
		if step.TenantID != e.TenantID {
			return errors.New("dataplane: step tenant does not match envelope")
		}
		if step.TraceID == "" {
			return errors.New("dataplane: step trace_id is required")
		}
		actualTraces[step.TraceID] = struct{}{}
	}
	expectedTraces := append([]string(nil), e.TraceIDs...)
	sort.Strings(expectedTraces)
	if len(expectedTraces) != len(actualTraces) {
		return errors.New("dataplane: trace_ids do not match steps")
	}
	for i, traceID := range expectedTraces {
		if i >= len(expectedTraces) || traceID == "" {
			return errors.New("dataplane: invalid trace_ids")
		}
	}
	for _, traceID := range expectedTraces {
		if _, ok := actualTraces[traceID]; !ok {
			return errors.New("dataplane: trace_ids do not match steps")
		}
	}
	return nil
}

func idempotencyKey(tenant string, steps []model.Step) (string, error) {
	// Hash only normalized, redacted facts. received_at is intentionally
	// excluded so a retry of the same batch gets the same key.
	payload := struct {
		Tenant string       `json:"tenant"`
		Steps  []model.Step `json:"steps"`
	}{Tenant: tenant, Steps: steps}
	b, err := json.Marshal(payload)
	if err != nil {
		return "", fmt.Errorf("dataplane: canonicalize event: %w", err)
	}
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:]), nil
}
