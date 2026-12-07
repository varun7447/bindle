// Package gateway contains the request-boundary core for the optional hosted
// LLM gateway. It deliberately has no provider SDK dependency: provider keys
// pass through the request and are never persisted.
package gateway

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/auth"
	"github.com/bindle-ai/bindle/backend/internal/cost"
	"github.com/bindle-ai/bindle/backend/internal/model"
)

type Call struct {
	Tenant              string
	Provider            string
	TraceID             string
	Status              int
	Duration            time.Duration
	RequestBytes        int64
	ResponseBytes       int64
	Model               string
	InputTokens         int64
	OutputTokens        int64
	CachedTokens        int64
	CacheCreationTokens int64
	CostUSD             float64
	CostKnown           bool
}

type Recorder interface {
	RecordGatewayCall(ctx context.Context, call Call) error
}

type Guard interface {
	Allow(tenant, provider string, requestBytes int64) error
}

type SpendGuard interface {
	Allow(ctx context.Context, tenant, provider string) error
	Record(ctx context.Context, tenant, provider string, costUSD float64, known bool) error
}

type StepSink interface {
	Write(ctx context.Context, steps []model.Step) error
}

// AuthenticatedStepSink is used for private pipeline emission. The credential
// is request-scoped and must not be persisted by an implementation.
type AuthenticatedStepSink interface {
	WriteAuthenticated(ctx context.Context, tenant, credential string, steps []model.Step) error
}

type Handler struct {
	Keys       auth.Resolver
	Providers  map[string]*url.URL
	Client     *http.Client
	Recorder   Recorder
	Steps      StepSink
	Prices     *cost.Table
	Guard      Guard
	Spend      SpendGuard
	MaxBody    int64
	MaxCapture int64
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if h.Keys == nil {
		http.Error(w, "gateway authentication is not configured", http.StatusServiceUnavailable)
		return
	}
	tenant, ok := h.Keys.Tenant(r)
	if !ok {
		http.Error(w, "invalid or missing Bindle key", http.StatusUnauthorized)
		return
	}
	provider, path, ok := route(r.URL.Path)
	if !ok {
		http.NotFound(w, r)
		return
	}
	base := h.Providers[provider]
	if base == nil || base.Scheme == "" || base.Host == "" {
		http.Error(w, "provider is not configured", http.StatusBadGateway)
		return
	}
	bodyLimit := h.MaxBody
	if bodyLimit <= 0 {
		bodyLimit = 8 << 20
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, bodyLimit+1))
	if err != nil || int64(len(body)) > bodyLimit {
		http.Error(w, "request body too large or unreadable", http.StatusRequestEntityTooLarge)
		return
	}
	if h.Guard != nil {
		if err := h.Guard.Allow(tenant, provider, int64(len(body))); err != nil {
			w.Header().Set("Retry-After", "60")
			http.Error(w, "gateway request guard rejected the call", http.StatusTooManyRequests)
			return
		}
	}
	if h.Spend != nil {
		if err := h.Spend.Allow(r.Context(), tenant, provider); err != nil {
			w.Header().Set("Retry-After", "60")
			http.Error(w, "gateway spend limit reached", http.StatusTooManyRequests)
			return
		}
	}
	credential := auth.KeyFromRequest(r)
	target := *base
	target.Path = strings.TrimRight(base.Path, "/") + path
	target.RawQuery = r.URL.RawQuery
	req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, target.String(), bytes.NewReader(body))
	if err != nil {
		http.Error(w, "could not create provider request", http.StatusBadGateway)
		return
	}
	copyProviderHeaders(req.Header, r.Header, r.Header.Get("x-bindle-key") != "")
	req.Header.Del("x-bindle-key")
	req.Header.Del("x-bindle-tenant")

	start := time.Now()
	client := h.Client
	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		h.recordAndEmit(r.Context(), credential, Call{
			Tenant: tenant, Provider: provider,
			TraceID: traceID(r), Status: http.StatusBadGateway,
			Duration: time.Since(start), RequestBytes: int64(len(body)),
			Model: requestModel(body),
		}, usage{Model: requestModel(body)})
		http.Error(w, "provider request failed", http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()
	for key, values := range resp.Header {
		for _, value := range values {
			w.Header().Add(key, value)
		}
	}
	w.WriteHeader(resp.StatusCode)
	maxCapture := h.MaxCapture
	if maxCapture <= 0 {
		maxCapture = 1 << 20
	}
	capture := &captureReader{r: resp.Body, max: maxCapture}
	written, _ := io.Copy(w, capture)
	u := parseUsage(provider, requestModel(body), capture.buf.Bytes())
	h.recordAndEmit(r.Context(), credential, Call{
		Tenant: tenant, Provider: provider,
		TraceID: traceID(r), Status: resp.StatusCode,
		Duration: time.Since(start), RequestBytes: int64(len(body)),
		ResponseBytes: written, Model: u.Model,
		InputTokens: u.InputTokens, OutputTokens: u.OutputTokens,
		CachedTokens:        u.CachedTokens,
		CacheCreationTokens: u.CacheCreationTokens,
	}, u)
}

type captureReader struct {
	r   io.Reader
	buf bytes.Buffer
	max int64
}

func (r *captureReader) Read(p []byte) (int, error) {
	n, err := r.r.Read(p)
	if n > 0 {
		_, _ = r.buf.Write(p[:n])
		if r.max > 0 && int64(r.buf.Len()) > r.max {
			raw := r.buf.Bytes()
			tail := append([]byte(nil), raw[len(raw)-int(r.max):]...)
			r.buf.Reset()
			_, _ = r.buf.Write(tail)
		}
	}
	return n, err
}

func (h *Handler) recordAndEmit(ctx context.Context, credential string, call Call, u usage) {
	if h.Prices != nil && u.Model != "" && u.CacheCreationTokens == 0 {
		call.CostUSD, call.CostKnown = h.Prices.ComputeAt(
			call.Provider, u.Model, u.InputTokens, u.OutputTokens, u.CachedTokens,
			time.Now().UTC().Add(-call.Duration),
		)
	}
	if h.Recorder != nil {
		_ = h.Recorder.RecordGatewayCall(ctx, call)
	}
	if h.Spend != nil {
		go func() {
			_ = h.Spend.Record(context.Background(), call.Tenant, call.Provider, call.CostUSD, call.CostKnown)
		}()
	}
	if h.Steps == nil || call.TraceID == "" {
		return
	}
	step := model.Step{
		TenantID:      call.Tenant,
		TraceID:       call.TraceID,
		StepID:        gatewayStepID(call),
		Name:          call.Provider + ".chat",
		Type:          model.StepLLM,
		Status:        model.StatusSuccess,
		Provider:      call.Provider,
		Model:         u.Model,
		InputTokens:   u.InputTokens,
		OutputTokens:  u.OutputTokens,
		CachedTokens:  u.CachedTokens,
		CostUSD:       call.CostUSD,
		CostKnown:     call.CostKnown,
		StartUnixNano: uint64(time.Now().Add(-call.Duration).UnixNano()),
		DurationMs:    float64(call.Duration) / float64(time.Millisecond),
		Attributes: map[string]string{
			"bindle.gateway":          "true",
			"bindle.http.status_code": strconv.Itoa(call.Status),
		},
	}
	if u.CacheCreationTokens > 0 {
		step.Attributes["bindle.gateway.cache_creation_input_tokens"] = strconv.FormatInt(u.CacheCreationTokens, 10)
	}
	if call.Status >= 400 {
		step.Status = model.StatusFailure
		step.ErrorMessage = "provider request returned HTTP " + strconv.Itoa(call.Status)
	}
	go func() {
		emitCtx, cancel := context.WithTimeout(context.Background(), 250*time.Millisecond)
		defer cancel()
		if authenticated, ok := h.Steps.(AuthenticatedStepSink); ok {
			_ = authenticated.WriteAuthenticated(emitCtx, call.Tenant, credential, []model.Step{step})
			return
		}
		_ = h.Steps.Write(emitCtx, []model.Step{step})
	}()
}

func gatewayStepID(call Call) string {
	sum := sha256.Sum256([]byte(call.Tenant + "\x00" + call.TraceID + "\x00" +
		call.Provider + "\x00" + strconv.FormatInt(time.Now().UnixNano(), 10)))
	return hex.EncodeToString(sum[:8])
}

func traceID(r *http.Request) string {
	if id := strings.TrimSpace(r.Header.Get("x-bindle-trace-id")); id != "" {
		return id
	}
	tp := strings.TrimSpace(r.Header.Get("traceparent"))
	parts := strings.Split(tp, "-")
	if len(parts) >= 2 && len(parts[1]) == 32 {
		return parts[1]
	}
	return ""
}

type window struct {
	start time.Time
	calls int
	bytes int64
}

// HourlyGuard is a bounded, in-memory request guard. It is intentionally
// conservative: it limits calls and request bytes, not estimated spend.
// Production spend enforcement must use the canonical pricing table after
// response usage has been parsed.
type HourlyGuard struct {
	MaxCalls int
	MaxBytes int64
	Now      func() time.Time
	mu       sync.Mutex
	windows  map[string]window
}

func (g *HourlyGuard) Allow(tenant, provider string, requestBytes int64) error {
	if g.MaxCalls <= 0 && g.MaxBytes <= 0 {
		return nil
	}
	now := time.Now().UTC()
	if g.Now != nil {
		now = g.Now().UTC()
	}
	key := tenant + "\x00" + provider
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.windows == nil {
		g.windows = map[string]window{}
	}
	w := g.windows[key]
	if w.start.IsZero() || now.Sub(w.start) >= time.Hour {
		w = window{start: now}
	}
	if g.MaxCalls > 0 && w.calls >= g.MaxCalls {
		return errLimit
	}
	if g.MaxBytes > 0 && w.bytes+requestBytes > g.MaxBytes {
		return errLimit
	}
	w.calls++
	w.bytes += requestBytes
	g.windows[key] = w
	return nil
}

var errLimit = &limitError{}

type limitError struct{}

func (*limitError) Error() string { return "gateway request limit exceeded" }

func route(path string) (provider, providerPath string, ok bool) {
	switch {
	case strings.HasPrefix(path, "/openai/"):
		return "openai", strings.TrimPrefix(path, "/openai"), true
	case strings.HasPrefix(path, "/anthropic/"):
		return "anthropic", strings.TrimPrefix(path, "/anthropic"), true
	default:
		return "", "", false
	}
}

func copyProviderHeaders(dst, src http.Header, forwardAuthorization bool) {
	keys := []string{"X-API-Key", "Anthropic-Version",
		"Anthropic-Beta", "OpenAI-Organization", "OpenAI-Project",
		"Content-Type", "Accept", "Accept-Encoding"}
	if forwardAuthorization {
		keys = append([]string{"Authorization"}, keys...)
	}
	for _, key := range keys {
		for _, value := range src.Values(key) {
			dst.Add(key, value)
		}
	}
}
