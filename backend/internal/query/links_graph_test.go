package query

import (
	"strings"
	"testing"
)

func TestBuildTraceGraphDirections(t *testing.T) {
	rootID := strings.Repeat("a", 32)
	previousID := strings.Repeat("b", 32)
	nextID := strings.Repeat("c", 32)
	graph := BuildTraceGraph(
		Run{TraceID: rootID, Agent: "triage", AgentVersion: "v2"},
		[]TraceLink{
			{Direction: "outgoing", Kind: LinkResumed, TraceID: previousID, StepID: "step-prev", StepName: "resume"},
			{Direction: "incoming", Kind: LinkHandoff, TraceID: nextID, StepID: "step-next", StepName: "handoff"},
		},
	)
	if len(graph.Nodes) != 3 || len(graph.Edges) != 2 {
		t.Fatalf("graph = %+v", graph)
	}
	if graph.Edges[0].From != previousID || graph.Edges[0].To != rootID {
		t.Fatalf("outgoing edge = %+v", graph.Edges[0])
	}
	if graph.Edges[1].From != rootID || graph.Edges[1].To != nextID {
		t.Fatalf("incoming edge = %+v", graph.Edges[1])
	}
}
