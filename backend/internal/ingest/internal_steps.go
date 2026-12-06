package ingest

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"

	"github.com/bindle-ai/bindle/backend/internal/auth"
	"github.com/bindle-ai/bindle/backend/internal/model"
	"github.com/bindle-ai/bindle/backend/internal/pipeline"
)

// InternalStepsHandler accepts payload-free, already-normalized steps from a
// private Bindle service such as the non-AWS LLM gateway. Tenant identity is
// always replaced from the authenticated key; the request body cannot choose
// a tenant.
type InternalStepsHandler struct {
	Keys         auth.Resolver
	Out          Submitter
	MaxBodyBytes int64
	Log          *slog.Logger
}

type internalStepsEnvelope struct {
	Steps []model.Step `json:"steps"`
}

func (h *InternalStepsHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	tenant, ok := h.Keys.Tenant(r)
	if !ok {
		http.Error(w, "invalid or missing API key", http.StatusUnauthorized)
		return
	}
	max := h.MaxBodyBytes
	if max <= 0 {
		max = 1 << 20
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, max+1))
	if err != nil || int64(len(body)) > max {
		http.Error(w, "request body too large or unreadable", http.StatusRequestEntityTooLarge)
		return
	}
	var envelope internalStepsEnvelope
	if err := json.Unmarshal(body, &envelope); err != nil || len(envelope.Steps) == 0 || len(envelope.Steps) > 1000 {
		http.Error(w, "invalid normalized step batch", http.StatusBadRequest)
		return
	}
	for i := range envelope.Steps {
		envelope.Steps[i].TenantID = tenant
	}
	if err := h.Out.Submit(envelope.Steps); err != nil {
		if errors.Is(err, pipeline.ErrBackpressure) {
			w.Header().Set("Retry-After", "1")
			http.Error(w, "ingest busy, retry", http.StatusServiceUnavailable)
			return
		}
		if h.Log != nil {
			h.Log.Error("internal step submit failed", "tenant", tenant, "err", err)
		}
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusAccepted)
}
