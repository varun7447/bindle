package alerts

import (
	"context"
	"fmt"
	"time"
)

func (e *Evaluator) detectProofs(ctx context.Context, tenant string, r Rule, now, from time.Time, _ int, ev eventFn) ([]Event, error) {
	if e.Proofs == nil {
		return nil, fmt.Errorf("proof alerts are not available")
	}
	proofs, err := e.Proofs.RecentProofs(ctx, tenant, from, now)
	if err != nil {
		return nil, err
	}
	matching := 0
	for _, proof := range proofs {
		switch r.Kind {
		case KindProofIncomplete:
			if proof.Completeness != "complete" {
				matching++
			}
		case KindProofContradiction:
			if proof.Reconciliation == "contradicted" {
				matching++
			}
		}
	}
	if matching < int(r.Threshold) {
		return nil, nil
	}
	slot := now.Truncate(time.Duration(r.WindowMinutes) * time.Minute).Unix()
	label := "incomplete"
	if r.Kind == KindProofContradiction {
		label = "contradicted"
	}
	return []Event{ev(
		fmt.Sprintf("proof:%s:%d", r.Kind, slot),
		fmt.Sprintf("%d %s Proof Pack%s created in the last %d minutes (threshold %d)", matching, label, plural(uint64(matching)), r.WindowMinutes, int(r.Threshold)),
		"",
		map[string]any{
			"matching":       matching,
			"threshold":      int(r.Threshold),
			"window_minutes": r.WindowMinutes,
			"proof_state":    label,
			"console_path":   "/evidence-map",
		},
	)}, nil
}
