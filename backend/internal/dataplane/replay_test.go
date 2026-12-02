package dataplane

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestReplayConnectorFixture(t *testing.T) {
	b, err := os.ReadFile(filepath.Join("testdata", "connector-event.json"))
	if err != nil {
		t.Fatal(err)
	}
	var got []Event
	events, steps, err := Replay(strings.NewReader(string(b)), func(event Event) error {
		got = append(got, event)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if events != 1 || steps != 1 || len(got) != 1 || got[0].Source != SourceConnector {
		t.Fatalf("replay = events %d steps %d got %#v", events, steps, got)
	}
}

func TestReplaySupportsNewlineDelimitedEvents(t *testing.T) {
	b, err := os.ReadFile(filepath.Join("testdata", "otlp-event.json"))
	if err != nil {
		t.Fatal(err)
	}
	input := string(b) + "\n" + string(b)
	events, steps, err := Replay(strings.NewReader(input), func(Event) error { return nil })
	if err != nil {
		t.Fatal(err)
	}
	if events != 2 || steps != 2 {
		t.Fatalf("replay = events %d steps %d", events, steps)
	}
}

func TestReplayRejectsInvalidEvent(t *testing.T) {
	if _, _, err := Replay(strings.NewReader(`{"schema":"bindle.data.v1"}`), func(Event) error { return nil }); err == nil {
		t.Fatal("accepted invalid replay event")
	}
}

func TestReplayWithDeadLetterContinuesAfterRejectedEvent(t *testing.T) {
	b, err := os.ReadFile(filepath.Join("testdata", "otlp-event.json"))
	if err != nil {
		t.Fatal(err)
	}
	input := `{"schema":"bindle.data.v1"}` + "\n" + string(b)
	var dead bytes.Buffer
	stats, err := ReplayWithDeadLetter(strings.NewReader(input), func(Event) error { return nil }, &dead)
	if err != nil {
		t.Fatal(err)
	}
	if stats.AcceptedEvents != 1 || stats.AcceptedSteps != 1 || stats.RejectedEvents != 1 {
		t.Fatalf("stats = %+v", stats)
	}
	if !strings.Contains(dead.String(), `"schema":"bindle.data.v1"`) {
		t.Fatalf("dead letter = %q", dead.String())
	}
}
