package replay

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

const (
	// MatrixMinVariants and MatrixMaxVariants keep one browser request from
	// turning into an unbounded provider fan-out.
	MatrixMinVariants = 2
	MatrixMaxVariants = 4
)

// MatrixVariant is one customer-requested counterfactual. APIKey is used for
// this request only and is never included in a result.
type MatrixVariant struct {
	ID          string    `json:"id"`
	Label       string    `json:"label"`
	Provider    string    `json:"provider"`
	Model       string    `json:"model"`
	APIKey      string    `json:"-"`
	Messages    []Message `json:"messages"`
	MaxTokens   int       `json:"max_tokens"`
	Temperature *float64  `json:"temperature,omitempty"`
}

type MatrixResult struct {
	ID     string  `json:"id"`
	Label  string  `json:"label"`
	Result *Result `json:"result,omitempty"`
	Error  string  `json:"error,omitempty"`
}

// ValidateMatrix validates every variant before any provider call is made.
func ValidateMatrix(variants []MatrixVariant) error {
	if len(variants) < MatrixMinVariants || len(variants) > MatrixMaxVariants {
		return fmt.Errorf("send between %d and %d replay variants", MatrixMinVariants, MatrixMaxVariants)
	}
	seen := make(map[string]struct{}, len(variants))
	for i, variant := range variants {
		id := strings.TrimSpace(variant.ID)
		if id == "" || len(id) > 40 || strings.ContainsAny(id, " \t\r\n/?#") {
			return fmt.Errorf("variant %d has an invalid ID", i+1)
		}
		if _, ok := seen[id]; ok {
			return fmt.Errorf("variant IDs must be unique")
		}
		seen[id] = struct{}{}
		if label := strings.TrimSpace(variant.Label); label != "" && len(label) > 120 {
			return fmt.Errorf("variant %d label is too long", i+1)
		}
		req := Request{
			Provider: variant.Provider, Model: variant.Model, APIKey: variant.APIKey,
			Messages: variant.Messages, MaxTokens: variant.MaxTokens, Temperature: variant.Temperature,
		}
		if err := Validate(req); err != nil {
			return fmt.Errorf("variant %s: %w", id, err)
		}
	}
	return nil
}

// RunMatrix runs variants sequentially so a bounded matrix cannot overwhelm
// the provider or the console request. One failed variant does not hide the
// results of the other variants.
func (r *Runner) RunMatrix(ctx context.Context, variants []MatrixVariant) ([]MatrixResult, error) {
	if err := ValidateMatrix(variants); err != nil {
		return nil, err
	}
	out := make([]MatrixResult, 0, len(variants))
	for _, variant := range variants {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		result, err := r.Run(ctx, Request{
			Provider: variant.Provider, Model: variant.Model, APIKey: variant.APIKey,
			Messages: variant.Messages, MaxTokens: variant.MaxTokens, Temperature: variant.Temperature,
		})
		item := MatrixResult{ID: strings.TrimSpace(variant.ID), Label: strings.TrimSpace(variant.Label)}
		if err != nil {
			if errors.Is(err, ErrUnsupported) {
				item.Error = "provider is not available in this build"
			} else {
				item.Error = scrub(err.Error(), variant.APIKey)
			}
		} else {
			item.Result = &result
		}
		out = append(out, item)
	}
	return out, nil
}
