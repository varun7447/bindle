package query

import (
	"context"
	"strings"
)

// Link kinds, from the bindle.link.kind attribute the SDKs set on the step
// that carries the link (bindle.resume(), MCP and A2A helpers). Links from
// other OpenTelemetry sources have no kind.
const (
	LinkResumed = "resumed" // the run continues an earlier one (queue, human approval)
	LinkHandoff = "handoff" // another agent took over
	LinkCalled  = "called"  // the run was started to serve another run's call
)

// LinkKind normalizes a bindle.link.kind value: one of the kinds above, or
// "" for anything else.
func LinkKind(v string) string {
	switch k := strings.ToLower(strings.TrimSpace(v)); k {
	case LinkResumed, LinkHandoff, LinkCalled:
		return k
	}
	return ""
}

// TraceLink is one link between a run and another run.
//
// Outgoing: a step of this run links to a span of another run (this run
// continues, takes over from, or serves that run). Incoming: a step of
// another run links to a span of this run.
type TraceLink struct {
	Direction string `json:"direction"` // "outgoing" | "incoming"
	Kind      string `json:"kind"`      // LinkResumed | LinkHandoff | LinkCalled | ""
	// The step that carries the link: in this run for outgoing links, in the
	// other run for incoming ones.
	StepID   string `json:"step_id"`
	StepName string `json:"step_name"`
	// The other run, and the span of it the link points to (outgoing) or
	// comes from (incoming).
	TraceID string `json:"trace_id"`
	SpanID  string `json:"span_id"`
	// Run is the other run's summary; nil when it is not stored (sampled
	// out, outside retention, or not yet ingested).
	Run *Run `json:"-"`
}

// LinkStore is implemented by stores that can follow links between runs.
// Kept apart from Store so existing implementations need no change.
type LinkStore interface {
	TraceLinks(ctx context.Context, tenant, traceID string, limit int) ([]TraceLink, error)
}

type TraceGraphNode struct {
	ID      string `json:"id"`
	TraceID string `json:"trace_id"`
	Kind    string `json:"kind"`
	Label   string `json:"label"`
	Run     *Run   `json:"run,omitempty"`
}

type TraceGraphEdge struct {
	ID       string `json:"id"`
	From     string `json:"from"`
	To       string `json:"to"`
	Kind     string `json:"kind"`
	StepID   string `json:"step_id"`
	StepName string `json:"step_name"`
}

type TraceGraph struct {
	Root  string           `json:"root"`
	Nodes []TraceGraphNode `json:"nodes"`
	Edges []TraceGraphEdge `json:"edges"`
}

// BuildTraceGraph projects the existing run-link model into a directional
// execution graph. A resumed outgoing link means the related run flows into
// the current run; an incoming link means the current run flows into it.
func BuildTraceGraph(root Run, links []TraceLink) TraceGraph {
	graph := TraceGraph{
		Root: root.TraceID,
		Nodes: []TraceGraphNode{{
			ID: root.TraceID, TraceID: root.TraceID, Kind: "run",
			Label: graphRunLabel(root), Run: &root,
		}},
		Edges: []TraceGraphEdge{},
	}
	seen := map[string]bool{root.TraceID: true}
	for i, link := range links {
		if link.TraceID == "" || link.TraceID == root.TraceID {
			continue
		}
		if !seen[link.TraceID] {
			seen[link.TraceID] = true
			node := TraceGraphNode{ID: link.TraceID, TraceID: link.TraceID, Kind: "run", Label: "Related run", Run: link.Run}
			if link.Run != nil {
				node.Label = graphRunLabel(*link.Run)
			}
			graph.Nodes = append(graph.Nodes, node)
		}
		from, to := link.TraceID, root.TraceID
		if link.Direction == "incoming" {
			from, to = root.TraceID, link.TraceID
		}
		graph.Edges = append(graph.Edges, TraceGraphEdge{
			ID:       graphEdgeID(i, from, to, link.StepID),
			From:     from,
			To:       to,
			Kind:     link.Kind,
			StepID:   link.StepID,
			StepName: link.StepName,
		})
	}
	return graph
}

func graphRunLabel(run Run) string {
	if run.Agent == "" {
		return "Run " + run.TraceID[:12]
	}
	if run.AgentVersion == "" {
		return run.Agent
	}
	return run.Agent + " · " + run.AgentVersion
}

func graphEdgeID(i int, from, to, step string) string {
	return from[:minLen(len(from), 12)] + ":" + to[:minLen(len(to), 12)] + ":" + step + ":" + string(rune('a'+i%26))
}

func minLen(a, b int) int {
	if a < b {
		return a
	}
	return b
}

// ParseLink splits a stored "traceid:spanid" link. ok is false for
// malformed values.
func ParseLink(v string) (traceID, spanID string, ok bool) {
	t, s, found := strings.Cut(v, ":")
	if !found || !isHex(t, 32) || !isHex(s, 16) {
		return "", "", false
	}
	return t, s, true
}

func isHex(s string, n int) bool {
	if len(s) != n {
		return false
	}
	for _, c := range s {
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return false
		}
	}
	return true
}
