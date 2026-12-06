package lifecycle

import "testing"

func TestTransitions(t *testing.T) {
	valid := [][2]State{
		{"", Queued},
		{Queued, Running},
		{Running, WaitingForApproval},
		{WaitingForApproval, Resumed},
		{Resumed, Running},
		{Running, Completed},
	}
	for _, pair := range valid {
		if err := Transition(pair[0], pair[1]); err != nil {
			t.Errorf("Transition(%q, %q): %v", pair[0], pair[1], err)
		}
	}
}

func TestRejectsInvalidAndTerminalTransitions(t *testing.T) {
	invalid := [][2]State{
		{"", Running},
		{Queued, Completed},
		{Running, Queued},
		{WaitingForEvent, WaitingForApproval},
		{Completed, Running},
		{Failed, Resumed},
	}
	for _, pair := range invalid {
		if err := Transition(pair[0], pair[1]); err == nil {
			t.Errorf("Transition(%q, %q) unexpectedly succeeded", pair[0], pair[1])
		}
	}
}

func TestParseStateNormalizesInput(t *testing.T) {
	got, err := ParseState(" Waiting_For_Event ")
	if err != nil || got != WaitingForEvent {
		t.Fatalf("ParseState() = %q, %v", got, err)
	}
}
