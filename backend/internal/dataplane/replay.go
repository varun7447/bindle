package dataplane

import (
	"encoding/json"
	"fmt"
	"io"
)

type ReplayStats struct {
	AcceptedEvents int
	AcceptedSteps  int
	RejectedEvents int
}

// Replay reads one or more JSON contract events and invokes apply for each
// event. It is intentionally storage-agnostic so connector and processor
// tests can replay redacted captures without AWS credentials.
func Replay(r io.Reader, apply func(Event) error) (events, steps int, err error) {
	stats, err := ReplayWithDeadLetter(r, apply, nil)
	if err != nil {
		return stats.AcceptedEvents, stats.AcceptedSteps, err
	}
	if stats.RejectedEvents > 0 {
		return stats.AcceptedEvents, stats.AcceptedSteps,
			fmt.Errorf("dataplane: replay rejected %d event(s)", stats.RejectedEvents)
	}
	return stats.AcceptedEvents, stats.AcceptedSteps, nil
}

// ReplayWithDeadLetter validates and applies every decodable event. An event
// that fails validation or the apply callback is written unchanged to
// deadLetter, when provided, as one JSON value per line. This gives operators
// a lossless quarantine stream while allowing healthy events in the same
// batch to proceed.
func ReplayWithDeadLetter(r io.Reader, apply func(Event) error, deadLetter io.Writer) (stats ReplayStats, err error) {
	if apply == nil {
		return stats, fmt.Errorf("dataplane: replay callback is required")
	}
	writeDeadLetter := func(raw []byte) error {
		if deadLetter == nil {
			return nil
		}
		if _, err := deadLetter.Write(append(raw, '\n')); err != nil {
			return fmt.Errorf("dataplane: write dead-letter event: %w", err)
		}
		return nil
	}
	dec := json.NewDecoder(r)
	for {
		var raw json.RawMessage
		if err := dec.Decode(&raw); err != nil {
			if err == io.EOF {
				return stats, nil
			}
			return stats, fmt.Errorf("dataplane: decode replay event: %w", err)
		}
		var event Event
		if err := json.Unmarshal(raw, &event); err != nil {
			if err := writeDeadLetter(raw); err != nil {
				return stats, err
			}
			stats.RejectedEvents++
			continue
		}
		if err := event.Validate(); err != nil {
			if err := writeDeadLetter(raw); err != nil {
				return stats, err
			}
			stats.RejectedEvents++
			continue
		}
		if err := apply(event); err != nil {
			if err := writeDeadLetter(raw); err != nil {
				return stats, err
			}
			stats.RejectedEvents++
			continue
		}
		stats.AcceptedEvents++
		stats.AcceptedSteps += len(event.Steps)
	}
}
