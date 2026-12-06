// Package lifecycle defines the durable execution state machine.
//
// The state machine is deliberately small and deterministic. Persistence
// layers may add timestamps, actors, and references, but they must not invent
// transitions outside this package.
package lifecycle

import (
	"fmt"
	"strings"
)

type State string

const (
	Queued             State = "queued"
	Running            State = "running"
	WaitingForApproval State = "waiting_for_approval"
	WaitingForEvent    State = "waiting_for_event"
	Resumed            State = "resumed"
	Completed          State = "completed"
	Failed             State = "failed"
	Cancelled          State = "cancelled"
	Expired            State = "expired"
)

func (s State) Valid() bool {
	switch s {
	case Queued, Running, WaitingForApproval, WaitingForEvent, Resumed,
		Completed, Failed, Cancelled, Expired:
		return true
	default:
		return false
	}
}

func (s State) Terminal() bool {
	switch s {
	case Completed, Failed, Cancelled, Expired:
		return true
	default:
		return false
	}
}

func ParseState(value string) (State, error) {
	s := State(strings.ToLower(strings.TrimSpace(value)))
	if !s.Valid() {
		return "", fmt.Errorf("lifecycle: invalid state %q", value)
	}
	return s, nil
}

// CanTransition reports whether moving from current to next is valid.
// An empty current state is only valid when creating a lifecycle at queued.
func CanTransition(current, next State) bool {
	if !next.Valid() {
		return false
	}
	if current == "" {
		return next == Queued
	}
	if current.Terminal() {
		return false
	}
	switch current {
	case Queued:
		return next == Running || next == Cancelled || next == Expired
	case Running:
		return next == WaitingForApproval || next == WaitingForEvent ||
			next == Completed || next == Failed || next == Cancelled
	case WaitingForApproval, WaitingForEvent:
		return next == Resumed || next == Cancelled || next == Expired
	case Resumed:
		return next == Running
	default:
		return false
	}
}

func Transition(current, next State) error {
	if !CanTransition(current, next) {
		if current == "" {
			return fmt.Errorf("lifecycle: cannot start at %q", next)
		}
		return fmt.Errorf("lifecycle: cannot transition from %q to %q", current, next)
	}
	return nil
}
