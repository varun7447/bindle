// Package cost computes per-step LLM cost from a server-side price table, so
// customers never redeploy when model prices change.
//
// Prices are never guessed. A model that isn't in the table, or a step that
// uses a price the provider doesn't publish (for example cached input on a
// model without caching), is reported as cost unknown.
package cost

import (
	"encoding/json"
	"fmt"
	"os"
	"regexp"
	"strings"
	"time"
)

// Price is USD per million tokens for one model.
type Price struct {
	InputPerMTok  float64 `json:"input_per_mtok"`
	OutputPerMTok float64 `json:"output_per_mtok"`
	// nil when the provider publishes no cached-input price.
	CachedInputPerMTok *float64 `json:"cached_input_per_mtok,omitempty"`

	// Prompts with more input tokens than LongAbove use the Long* prices
	// (0 = no long-prompt tier). A nil Long* price means "not published".
	LongAbove              int64    `json:"long_above_input_tokens,omitempty"`
	LongInputPerMTok       *float64 `json:"long_input_per_mtok,omitempty"`
	LongOutputPerMTok      *float64 `json:"long_output_per_mtok,omitempty"`
	LongCachedInputPerMTok *float64 `json:"long_cached_input_per_mtok,omitempty"`

	// Provenance, for people maintaining the table (not used in math).
	Source string `json:"source,omitempty"`
	AsOf   string `json:"as_of,omitempty"`

	// EffectiveFrom is inclusive and EffectiveTo is exclusive. Empty bounds
	// preserve the legacy behavior of a price that applies at all times.
	EffectiveFrom string `json:"effective_from,omitempty"`
	EffectiveTo   string `json:"effective_to,omitempty"`
}

// F is a helper for literal prices in Go code and tests.
func F(v float64) *float64 { return &v }

// Table maps "provider/model" or "model" to a Price.
type Table struct {
	prices map[string][]Price
}

// Load reads a JSON price table. An empty path returns an empty table
// (cost is then reported as unknown rather than guessed). Keys starting
// with "_" are comments.
func Load(path string) (*Table, error) {
	t := &Table{prices: map[string][]Price{}}
	if path == "" {
		return t, nil
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	raw := map[string]json.RawMessage{}
	if err := json.Unmarshal(b, &raw); err != nil {
		return nil, err
	}
	for k, v := range raw {
		if strings.HasPrefix(k, "_") {
			continue
		}
		var schedule []Price
		if len(v) > 0 && v[0] == '[' {
			if err := json.Unmarshal(v, &schedule); err != nil {
				return nil, fmt.Errorf("%s: %w", k, err)
			}
		} else {
			var p Price
			if err := json.Unmarshal(v, &p); err != nil {
				return nil, fmt.Errorf("%s: %w", k, err)
			}
			schedule = []Price{p}
		}
		if err := validateSchedule(k, schedule); err != nil {
			return nil, err
		}
		t.prices[strings.ToLower(k)] = schedule
	}
	return t, nil
}

// New builds a table from a map (useful in tests).
func New(prices map[string]Price) *Table {
	t := &Table{prices: map[string][]Price{}}
	for k, v := range prices {
		t.prices[strings.ToLower(k)] = []Price{v}
	}
	return t
}

// Len is the number of priced models.
func (t *Table) Len() int {
	if t == nil {
		return 0
	}
	return len(t.prices)
}

// A key may match a longer model name only through a version or date
// suffix ("claude-opus-4-5-20251101", "gpt-4o-2024-08-06", "...@20250514",
// "...-v1:0", "...-latest"), never through a different model's name:
// "gpt-5" must not price "gpt-5-mini", and "claude-fable-5" must not price
// a future "claude-fable-5-3".
var versionSuffix = regexp.MustCompile(`^(?:[-@](?:\d{4}-?\d{2}-?\d{2}|\d{8}|v\d+(?::\d+)?|latest|preview)\b)`)

// Lookup finds the price for provider/model using the current UTC time.
// LookupAt is the historical form used when a span has an event timestamp.
func (t *Table) Lookup(provider, model string) (Price, bool) {
	return t.LookupAt(provider, model, time.Now().UTC())
}

// LookupAt finds the price active at at for provider/model: "provider/model"
// first, then a provider-less "model" key, then the longest key that the
// model extends with only a version or date suffix.
func (t *Table) LookupAt(provider, model string, at time.Time) (Price, bool) {
	if t == nil || model == "" {
		return Price{}, false
	}
	provider, model = strings.ToLower(provider), strings.ToLower(model)
	if ps, ok := t.prices[provider+"/"+model]; ok {
		return active(ps, at)
	}
	if ps, ok := t.prices[model]; ok {
		return active(ps, at)
	}
	best, bestLen := Price{}, 0
	for k, ps := range t.prices {
		key := k
		if i := strings.Index(k, "/"); i >= 0 {
			if k[:i] != provider {
				continue
			}
			key = k[i+1:]
		}
		if len(key) > bestLen && strings.HasPrefix(model, key) && versionSuffix.MatchString(model[len(key):]) {
			if p, ok := active(ps, at); ok {
				best, bestLen = p, len(key)
			}
		}
	}
	return best, bestLen > 0
}

// Compute returns the USD cost of one step and whether it could be priced.
// in counts all input tokens (cached included); cached is the cached part.
func (t *Table) Compute(provider, model string, in, out, cached int64) (float64, bool) {
	return t.ComputeAt(provider, model, in, out, cached, time.Now().UTC())
}

// ComputeAt computes using the price active at at. The timestamp comes from
// the span, so future price changes do not rewrite historical cost.
func (t *Table) ComputeAt(provider, model string, in, out, cached int64, at time.Time) (float64, bool) {
	p, ok := t.LookupAt(provider, model, at)
	if !ok {
		return 0, false
	}
	inPrice, outPrice, cachedPrice := &p.InputPerMTok, &p.OutputPerMTok, p.CachedInputPerMTok
	if p.LongAbove > 0 && in > p.LongAbove {
		inPrice, outPrice, cachedPrice = p.LongInputPerMTok, p.LongOutputPerMTok, p.LongCachedInputPerMTok
		if inPrice == nil || outPrice == nil {
			return 0, false
		}
	}
	if cached < 0 {
		cached = 0
	}
	if cached > in {
		cached = in
	}
	if cached > 0 && cachedPrice == nil {
		return 0, false // no published cached price: don't guess
	}
	c := float64(in-cached)**inPrice/1e6 + float64(out)**outPrice/1e6
	if cached > 0 {
		c += float64(cached) * *cachedPrice / 1e6
	}
	return c, true
}

func active(ps []Price, at time.Time) (Price, bool) {
	for _, p := range ps {
		from, to, err := interval(p)
		if err != nil {
			continue
		}
		if !at.Before(from) && (to.IsZero() || at.Before(to)) {
			return p, true
		}
	}
	return Price{}, false
}

func interval(p Price) (time.Time, time.Time, error) {
	from := time.Time{}
	to := time.Time{}
	var err error
	if p.EffectiveFrom != "" {
		from, err = parseDate(p.EffectiveFrom)
		if err != nil {
			return time.Time{}, time.Time{}, fmt.Errorf("effective_from %q: %w", p.EffectiveFrom, err)
		}
	}
	if p.EffectiveTo != "" {
		to, err = parseDate(p.EffectiveTo)
		if err != nil {
			return time.Time{}, time.Time{}, fmt.Errorf("effective_to %q: %w", p.EffectiveTo, err)
		}
	}
	if !to.IsZero() && !from.IsZero() && !from.Before(to) {
		return time.Time{}, time.Time{}, fmt.Errorf("effective_from must be before effective_to")
	}
	return from, to, nil
}

func parseDate(s string) (time.Time, error) {
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t.UTC(), nil
	}
	return time.Parse("2006-01-02", s)
}

func validateSchedule(key string, ps []Price) error {
	if len(ps) == 0 {
		return fmt.Errorf("%s: price schedule must not be empty", key)
	}
	for i := range ps {
		if _, _, err := interval(ps[i]); err != nil {
			return fmt.Errorf("%s price %d: %w", key, i+1, err)
		}
	}
	for i := range ps {
		for j := i + 1; j < len(ps); j++ {
			af, at, _ := interval(ps[i])
			bf, bt, _ := interval(ps[j])
			if (at.IsZero() || bf.Before(at)) && (bt.IsZero() || af.Before(bt)) {
				return fmt.Errorf("%s: overlapping effective price intervals", key)
			}
		}
	}
	return nil
}
