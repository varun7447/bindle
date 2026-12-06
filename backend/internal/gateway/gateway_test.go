package gateway

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/auth"
	"github.com/bindle-ai/bindle/backend/internal/cost"
	"github.com/bindle-ai/bindle/backend/internal/model"
)

func TestGatewayAuthenticatesAndForwardsWithoutBindleKey(t *testing.T) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" {
			t.Errorf("path = %s", r.URL.Path)
		}
		if r.Header.Get("x-bindle-key") != "" || r.Header.Get("x-bindle-tenant") != "" {
			t.Fatal("Bindle credentials leaked upstream")
		}
		if r.Header.Get("Authorization") != "Bearer provider-secret" {
			t.Fatal("provider authorization was not forwarded")
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer provider.Close()
	base, _ := url.Parse(provider.URL)
	keys, _ := auth.ParseEnv("bd_test=tenant-a")
	h := &Handler{Keys: keys, Providers: map[string]*url.URL{"openai": base}}
	req := httptest.NewRequest(http.MethodPost, "/openai/v1/chat/completions", nil)
	req.Header.Set("x-bindle-key", "bd_test")
	req.Header.Set("Authorization", "Bearer provider-secret")
	res := httptest.NewRecorder()
	h.ServeHTTP(res, req)
	if res.Code != http.StatusOK || res.Body.String() != `{"ok":true}` {
		t.Fatalf("response %d %q", res.Code, res.Body.String())
	}
}

func TestGatewayDoesNotForwardBearerBindleCredentialUpstream(t *testing.T) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("Authorization"); got != "" {
			t.Errorf("Bindle bearer credential leaked upstream: %q", got)
		}
		if got := r.Header.Get("x-bindle-key"); got != "" {
			t.Errorf("Bindle key leaked upstream: %q", got)
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer provider.Close()
	base, _ := url.Parse(provider.URL)
	keys, _ := auth.ParseEnv("bd_test=tenant-a")
	h := &Handler{Keys: keys, Providers: map[string]*url.URL{"openai": base}}
	req := httptest.NewRequest(http.MethodPost, "/openai/v1/chat/completions", strings.NewReader(`{"model":"gpt-4o"}`))
	req.Header.Set("Authorization", "Bearer bd_test")
	res := httptest.NewRecorder()
	h.ServeHTTP(res, req)
	if res.Code != http.StatusOK || res.Body.String() != `{"ok":true}` {
		t.Fatalf("response %d %q", res.Code, res.Body.String())
	}
}

func TestHTTPStepSinkUsesCredentialOnlyForPrivateRequest(t *testing.T) {
	var got internalStepsEnvelope
	var gotKey string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotKey = r.Header.Get("x-bindle-key")
		if err := json.NewDecoder(r.Body).Decode(&got); err != nil {
			t.Fatal(err)
		}
		w.WriteHeader(http.StatusAccepted)
	}))
	defer server.Close()

	sink := &HTTPStepSink{URL: server.URL}
	steps := []model.Step{{TenantID: "tenant-a", TraceID: "trace-a", Type: model.StepLLM}}
	if err := sink.WriteAuthenticated(context.Background(), "tenant-a", "bd_secret", steps); err != nil {
		t.Fatal(err)
	}
	if gotKey != "bd_secret" || len(got.Steps) != 1 || got.Steps[0].TenantID != "tenant-a" {
		t.Fatalf("private request key=%q steps=%+v", gotKey, got.Steps)
	}
}

func TestGatewayParsesUsageAndEmitsCanonicalLLMStep(t *testing.T) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"model":"gpt-4o","usage":{"prompt_tokens":1000,"completion_tokens":200,"prompt_tokens_details":{"cached_tokens":250}}}`))
	}))
	defer provider.Close()
	base, _ := url.Parse(provider.URL)
	keys, _ := auth.ParseEnv("bd_test=tenant-a")
	steps := &stepSink{}
	prices := cost.New(map[string]cost.Price{
		"openai/gpt-4o": {InputPerMTok: 1, OutputPerMTok: 2, CachedInputPerMTok: cost.F(0.5)},
	})
	h := &Handler{
		Keys: keys, Providers: map[string]*url.URL{"openai": base},
		Steps: steps, Prices: prices,
	}
	req := httptest.NewRequest(http.MethodPost, "/openai/v1/chat/completions", strings.NewReader(`{"model":"gpt-4o"}`))
	req.Header.Set("x-bindle-key", "bd_test")
	req.Header.Set("x-bindle-trace-id", "0123456789abcdef0123456789abcdef")
	res := httptest.NewRecorder()
	h.ServeHTTP(res, req)
	if res.Code != http.StatusOK {
		t.Fatalf("response status = %d", res.Code)
	}
	if !steps.wait(1) {
		t.Fatal("gateway did not emit an LLM step")
	}
	got := steps.steps[0]
	if got.Type != model.StepLLM || got.Status != model.StatusSuccess || got.Provider != "openai" || got.Model != "gpt-4o" {
		t.Fatalf("step = %+v", got)
	}
	if got.InputTokens != 1000 || got.OutputTokens != 200 || got.CachedTokens != 250 {
		t.Fatalf("usage = %+v", got)
	}
	wantCost := (750.0*1 + 250.0*0.5 + 200.0*2) / 1e6
	if !got.CostKnown || got.CostUSD != wantCost {
		t.Fatalf("cost = %v known=%v want %v", got.CostUSD, got.CostKnown, wantCost)
	}
}

func TestGatewaySpendGuardRunsBeforeProviderAndRecordsKnownCost(t *testing.T) {
	providerCalls := 0
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		providerCalls++
		_, _ = w.Write([]byte(`{"model":"gpt-4o","usage":{"prompt_tokens":1,"completion_tokens":1}}`))
	}))
	defer provider.Close()
	base, _ := url.Parse(provider.URL)
	keys, _ := auth.ParseEnv("bd_test=tenant-a")
	spend := &fakeSpendGuard{}
	h := &Handler{
		Keys: keys, Providers: map[string]*url.URL{"openai": base},
		Spend: spend, Prices: cost.New(map[string]cost.Price{
			"openai/gpt-4o": {InputPerMTok: 1, OutputPerMTok: 1},
		}),
	}
	req := httptest.NewRequest(http.MethodPost, "/openai/v1/chat/completions", strings.NewReader(`{"model":"gpt-4o"}`))
	req.Header.Set("x-bindle-key", "bd_test")
	res := httptest.NewRecorder()
	h.ServeHTTP(res, req)
	if res.Code != http.StatusOK || providerCalls != 1 {
		t.Fatalf("response=%d providerCalls=%d", res.Code, providerCalls)
	}
	if !spend.waitRecorded() {
		t.Fatalf("spend record = %+v", spend)
	}
	spend.mu.Lock()
	recorded, known, amount := spend.recorded, spend.known, spend.costUSD
	spend.mu.Unlock()
	if !recorded || !known || amount <= 0 {
		t.Fatalf("spend record = %+v", spend)
	}

	spend.block = true
	req = httptest.NewRequest(http.MethodPost, "/openai/v1/chat/completions", strings.NewReader(`{"model":"gpt-4o"}`))
	req.Header.Set("x-bindle-key", "bd_test")
	res = httptest.NewRecorder()
	h.ServeHTTP(res, req)
	if res.Code != http.StatusTooManyRequests || providerCalls != 1 {
		t.Fatalf("blocked response=%d providerCalls=%d", res.Code, providerCalls)
	}
}

func TestParseUsageSupportsProviderJSONAndSSE(t *testing.T) {
	openai := parseUsage("openai", "gpt-4o", []byte(`{"model":"gpt-4o-2024-08-06","usage":{"prompt_tokens":12,"completion_tokens":7,"prompt_tokens_details":{"cached_tokens":3}}}`))
	if openai.Model != "gpt-4o-2024-08-06" || openai.InputTokens != 12 || openai.OutputTokens != 7 || openai.CachedTokens != 3 {
		t.Fatalf("openai usage = %+v", openai)
	}
	responses := parseUsage("openai", "gpt-4o", []byte(`{"model":"gpt-4o","usage":{"input_tokens":18,"output_tokens":6,"input_tokens_details":{"cached_tokens":5}}}`))
	if responses.Model != "gpt-4o" || responses.InputTokens != 18 || responses.OutputTokens != 6 || responses.CachedTokens != 5 {
		t.Fatalf("openai responses usage = %+v", responses)
	}
	anthropic := parseUsage("anthropic", "claude-sonnet", []byte("data: {\"model\":\"claude-sonnet\",\"usage\":{\"input_tokens\":10,\"output_tokens\":4,\"cache_read_input_tokens\":2,\"cache_creation_input_tokens\":8}}\n\ndata: [DONE]\n"))
	if anthropic.Model != "claude-sonnet" || anthropic.InputTokens != 10 || anthropic.OutputTokens != 4 || anthropic.CachedTokens != 2 || anthropic.CacheCreationTokens != 8 {
		t.Fatalf("anthropic usage = %+v", anthropic)
	}
}

func TestCaptureReaderRetainsSSEUsageAtResponseTail(t *testing.T) {
	body := strings.Repeat("x", 32) + "\ndata: {\"model\":\"gpt-4o\",\"usage\":{\"prompt_tokens\":2,\"completion_tokens\":1}}\n"
	reader := &captureReader{r: strings.NewReader(body), max: 128}
	_, _ = io.Copy(io.Discard, reader)
	got := parseUsage("openai", "fallback", reader.buf.Bytes())
	if got.Model != "gpt-4o" || got.InputTokens != 2 || got.OutputTokens != 1 {
		t.Fatalf("usage = %+v, captured %q", got, reader.buf.String())
	}
}

func TestHourlyGuardLimitsCallsPerTenantAndProvider(t *testing.T) {
	now := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)
	g := &HourlyGuard{MaxCalls: 1, Now: func() time.Time { return now }}
	if err := g.Allow("tenant-a", "openai", 10); err != nil {
		t.Fatal(err)
	}
	if err := g.Allow("tenant-a", "openai", 10); err == nil {
		t.Fatal("second call should be rejected")
	}
	if err := g.Allow("tenant-b", "openai", 10); err != nil {
		t.Fatal(err)
	}
	now = now.Add(time.Hour)
	if err := g.Allow("tenant-a", "openai", 10); err != nil {
		t.Fatal(err)
	}
}

type recorder struct{ call Call }

func (r *recorder) RecordGatewayCall(_ context.Context, call Call) error {
	r.call = call
	return nil
}

type stepSink struct {
	mu    sync.Mutex
	steps []model.Step
}

type fakeSpendGuard struct {
	mu       sync.Mutex
	block    bool
	recorded bool
	known    bool
	costUSD  float64
}

func (s *fakeSpendGuard) Allow(context.Context, string, string) error {
	s.mu.Lock()
	block := s.block
	s.mu.Unlock()
	if block {
		return errors.New("spend limit")
	}
	return nil
}

func (s *fakeSpendGuard) Record(_ context.Context, _ string, _ string, costUSD float64, known bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.recorded, s.known, s.costUSD = true, known, costUSD
	return nil
}

func (s *fakeSpendGuard) waitRecorded() bool {
	for deadline := time.Now().Add(time.Second); time.Now().Before(deadline); {
		s.mu.Lock()
		ok := s.recorded
		s.mu.Unlock()
		if ok {
			return true
		}
		time.Sleep(time.Millisecond)
	}
	return false
}

func (s *stepSink) Write(_ context.Context, steps []model.Step) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.steps = append(s.steps, steps...)
	return nil
}

func (s *stepSink) wait(n int) bool {
	for deadline := time.Now().Add(time.Second); time.Now().Before(deadline); {
		s.mu.Lock()
		ok := len(s.steps) >= n
		s.mu.Unlock()
		if ok {
			return true
		}
		time.Sleep(time.Millisecond)
	}
	return false
}

func BenchmarkGatewayForwarding(b *testing.B) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"model":"unknown","usage":{"prompt_tokens":1,"completion_tokens":1}}`))
	}))
	defer provider.Close()
	base, _ := url.Parse(provider.URL)
	keys, _ := auth.ParseEnv("bd_test=tenant-a")
	h := &Handler{Keys: keys, Providers: map[string]*url.URL{"openai": base}, MaxCapture: 1 << 20, Client: benchmarkHTTPClient()}
	b.ReportAllocs()
	b.SetBytes(int64(len(`{"model":"unknown"}`)))
	for i := 0; i < b.N; i++ {
		req := httptest.NewRequest(http.MethodPost, "/openai/v1/chat/completions", strings.NewReader(`{"model":"unknown"}`))
		req.Header.Set("x-bindle-key", "bd_test")
		res := httptest.NewRecorder()
		h.ServeHTTP(res, req)
		if res.Code != http.StatusOK {
			b.Fatalf("response status = %d", res.Code)
		}
	}
}

func BenchmarkGatewayForwardingParallel(b *testing.B) {
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"model":"unknown","usage":{"prompt_tokens":1,"completion_tokens":1}}`))
	}))
	defer provider.Close()
	base, _ := url.Parse(provider.URL)
	keys, _ := auth.ParseEnv("bd_test=tenant-a")
	h := &Handler{Keys: keys, Providers: map[string]*url.URL{"openai": base}, MaxCapture: 1 << 20, Client: benchmarkHTTPClient()}
	b.ReportAllocs()
	b.RunParallel(func(pb *testing.PB) {
		for pb.Next() {
			req := httptest.NewRequest(http.MethodPost, "/openai/v1/chat/completions", strings.NewReader(`{"model":"unknown"}`))
			req.Header.Set("x-bindle-key", "bd_test")
			res := httptest.NewRecorder()
			h.ServeHTTP(res, req)
			if res.Code != http.StatusOK {
				b.Errorf("response status = %d", res.Code)
			}
		}
	})
}

func benchmarkHTTPClient() *http.Client {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.MaxIdleConns = 512
	transport.MaxIdleConnsPerHost = 512
	transport.MaxConnsPerHost = 512
	return &http.Client{Transport: transport}
}

func TestGatewayRejectsUnknownRouteAndTenant(t *testing.T) {
	keys, _ := auth.ParseEnv("bd_test=tenant-a")
	h := &Handler{Keys: keys, Providers: map[string]*url.URL{}}
	for _, tc := range []struct {
		path string
		want int
	}{{"/v1/chat/completions", http.StatusNotFound}, {"/openai/v1/chat/completions", http.StatusUnauthorized}} {
		req := httptest.NewRequest(http.MethodPost, tc.path, nil)
		if tc.want != http.StatusUnauthorized {
			req.Header.Set("x-bindle-key", "bd_test")
		}
		res := httptest.NewRecorder()
		h.ServeHTTP(res, req)
		if res.Code != tc.want {
			t.Errorf("%s: got %d want %d", tc.path, res.Code, tc.want)
		}
	}
}
