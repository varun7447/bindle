// Command bindle-gateway runs the optional hosted LLM request gateway.
//
// Provider credentials are supplied per request and are never stored by this
// process. Bindle authenticates the tenant with BINDLE_API_KEYS in development
// or the control-plane key resolver in deployments.
//
// Environment:
//
//	BINDLE_GATEWAY_LISTEN                 listen address (default :8090)
//	BINDLE_GATEWAY_OPENAI_URL             provider base URL, e.g. https://api.openai.com
//	BINDLE_GATEWAY_ANTHROPIC_URL          provider base URL
//	BINDLE_GATEWAY_MAX_BODY_BYTES         request cap (default 8 MiB)
//	BINDLE_GATEWAY_MAX_CAPTURE_BYTES      response usage capture cap (default 1 MiB)
//	BINDLE_GATEWAY_MAX_CALLS_PER_HOUR     optional per-tenant/provider call cap
//	BINDLE_GATEWAY_MAX_REQUEST_BYTES_HOUR optional per-tenant/provider byte cap
//	BINDLE_GATEWAY_MAX_SPEND_USD_HOUR     optional durable hourly spend cap
//	BINDLE_GATEWAY_INGEST_URL             private normalized-step endpoint
//	BINDLE_API_KEYS                        static key=tenant entries for development
//	BINDLE_CONTROL_DB_URL                  production key resolver
//	BINDLE_PRICING_FILE                    canonical pricing table
//	BINDLE_GATEWAY_SINK                    stdout or opensearch (default stdout)
//
// With a control-plane database, BINDLE_GATEWAY_MAX_SPEND_USD_HOUR enables a
// durable per-tenant/provider hourly cap. Unknown-priced calls are not counted.
package main

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/auth"
	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/cost"
	"github.com/bindle-ai/bindle/backend/internal/gateway"
	"github.com/bindle-ai/bindle/backend/internal/model"
	"github.com/bindle-ai/bindle/backend/internal/payload"
	"github.com/bindle-ai/bindle/backend/internal/pipeline"
	"github.com/bindle-ai/bindle/backend/internal/search"
	"github.com/bindle-ai/bindle/backend/internal/sink"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if err := run(log); err != nil {
		log.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	keys, db, err := resolveKeys(log, ctx)
	if err != nil {
		return err
	}
	if db != nil {
		defer db.Close()
	}
	prices, err := cost.Load(os.Getenv("BINDLE_PRICING_FILE"))
	if err != nil {
		return err
	}
	providers, err := providerURLs()
	if err != nil {
		return err
	}

	var steps gateway.StepSink
	var batcher *pipeline.Batcher
	if ingestURL := strings.TrimSpace(os.Getenv("BINDLE_GATEWAY_INGEST_URL")); ingestURL != "" {
		steps = &gateway.HTTPStepSink{
			URL:    ingestURL,
			Client: &http.Client{Timeout: 5 * time.Second},
		}
		log.Info("gateway emitting to private ingest pipeline", "url", ingestURL)
	} else {
		out, err := gatewaySink(log, ctx)
		if err != nil {
			return err
		}
		batcher = pipeline.NewBatcher(out, 20_000, 500, 250*time.Millisecond, log)
		batcher.MaxBytes = envInt64("BINDLE_GATEWAY_BUFFER_MAX_BYTES", 64<<20)
		go batcher.Run(ctx)
		steps = batchSubmitter{batcher}
	}

	h := &gateway.Handler{
		Keys: keys, Providers: providers, Prices: prices, Steps: steps,
		MaxBody:    envInt64("BINDLE_GATEWAY_MAX_BODY_BYTES", 8<<20),
		MaxCapture: envInt64("BINDLE_GATEWAY_MAX_CAPTURE_BYTES", 1<<20),
		Guard: &gateway.HourlyGuard{
			MaxCalls: int(envInt64("BINDLE_GATEWAY_MAX_CALLS_PER_HOUR", 0)),
			MaxBytes: envInt64("BINDLE_GATEWAY_MAX_REQUEST_BYTES_HOUR", 0),
		},
	}
	if db != nil {
		h.Spend = &control.GatewaySpendGuard{
			DB: db, LimitUSD: envFloat64("BINDLE_GATEWAY_MAX_SPEND_USD_HOUR", 0),
		}
	}
	mux := http.NewServeMux()
	mux.Handle("/", h)
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) })
	srv := &http.Server{
		Addr:              env("BINDLE_GATEWAY_LISTEN", ":8090"),
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      0, // streaming provider responses must not be cut off
		IdleTimeout:       120 * time.Second,
	}
	errCh := make(chan error, 1)
	go func() {
		log.Info("bindle-gateway listening", "addr", srv.Addr, "providers", len(providers))
		errCh <- srv.ListenAndServe()
	}()
	select {
	case err := <-errCh:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdown)
	stop()
	if batcher != nil {
		batcher.Wait()
	}
	return nil
}

type batchSubmitter struct{ batcher *pipeline.Batcher }

func (s batchSubmitter) Write(_ context.Context, steps []model.Step) error {
	return s.batcher.Submit(steps)
}

func resolveKeys(log *slog.Logger, ctx context.Context) (auth.Resolver, *sql.DB, error) {
	db, err := control.OpenFromEnv("BINDLE_CONTROL_DB_URL")
	if err != nil {
		return nil, nil, err
	}
	static := os.Getenv("BINDLE_API_KEYS")
	if db != nil && static != "" {
		db.Close()
		return nil, nil, errors.New("set either BINDLE_CONTROL_DB_URL or BINDLE_API_KEYS, not both")
	}
	if db != nil {
		r := &control.KeyResolver{DB: db, Log: log}
		go r.RunUsageFlusher(ctx, time.Minute)
		return r, db, nil
	}
	k, err := auth.ParseEnv(static)
	if err != nil {
		return nil, nil, err
	}
	if static == "" {
		return nil, nil, errors.New("gateway authentication needs BINDLE_CONTROL_DB_URL or BINDLE_API_KEYS")
	}
	log.Warn("using static BINDLE_API_KEYS: for tests and development only")
	return k, nil, nil
}

func providerURLs() (map[string]*url.URL, error) {
	out := map[string]*url.URL{}
	for _, p := range []string{"openai", "anthropic"} {
		raw := strings.TrimSpace(os.Getenv("BINDLE_GATEWAY_" + strings.ToUpper(p) + "_URL"))
		if raw == "" {
			continue
		}
		u, err := url.Parse(raw)
		if err != nil || u.Scheme == "" || u.Host == "" {
			return nil, errors.New("invalid BINDLE_GATEWAY_" + strings.ToUpper(p) + "_URL")
		}
		out[p] = u
	}
	if len(out) == 0 {
		return nil, errors.New("configure at least one BINDLE_GATEWAY_*_URL")
	}
	return out, nil
}

func gatewaySink(log *slog.Logger, ctx context.Context) (pipeline.Sink, error) {
	if env("BINDLE_GATEWAY_SINK", "stdout") == "stdout" {
		return &sink.Contract{Inner: &sink.Stdout{}}, nil
	}
	if env("BINDLE_GATEWAY_SINK", "stdout") != "opensearch" {
		return nil, errors.New("BINDLE_GATEWAY_SINK must be stdout or opensearch")
	}
	client, err := search.FromEnv(os.Getenv, env("BINDLE_SEARCH_USER", search.DefaultUsers.Writer), os.Getenv("BINDLE_SEARCH_PASSWORD"))
	if err != nil {
		return nil, err
	}
	blobs, err := payload.FromURL(os.Getenv("BINDLE_PAYLOAD_STORE"), os.Getenv)
	if err != nil {
		return nil, err
	}
	w := &search.Writer{
		Client: client, Names: search.Names{Prefix: os.Getenv("BINDLE_SEARCH_PREFIX")},
		Log: log, Retention: time.Duration(envInt64("BINDLE_RETENTION_DAYS", 30*24)) * time.Hour,
		Payloads: blobs, OffloadBytes: int(envInt64("BINDLE_PAYLOAD_OFFLOAD_BYTES", 32<<10)),
	}
	go w.Maintain(ctx, time.Hour)
	return &sink.Contract{Inner: w}, nil
}

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func envInt64(key string, fallback int64) int64 {
	if value := os.Getenv(key); value != "" {
		if parsed, err := strconv.ParseInt(value, 10, 64); err == nil {
			return parsed
		}
	}
	return fallback
}

func envFloat64(key string, fallback float64) float64 {
	if value := os.Getenv(key); value != "" {
		if parsed, err := strconv.ParseFloat(value, 64); err == nil {
			return parsed
		}
	}
	return fallback
}
