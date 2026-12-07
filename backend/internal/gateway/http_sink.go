package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"

	"github.com/bindle-ai/bindle/backend/internal/model"
)

// HTTPStepSink sends already-normalized, payload-free gateway steps to the
// private ingest pipeline. The Bindle credential is used only for this
// request and is never included in the serialized body.
type HTTPStepSink struct {
	URL    string
	Client *http.Client
}

type internalStepsEnvelope struct {
	Steps []model.Step `json:"steps"`
}

func (s *HTTPStepSink) Write(context.Context, []model.Step) error {
	return errors.New("gateway HTTP sink requires request authentication")
}

func (s *HTTPStepSink) WriteAuthenticated(ctx context.Context, _ string, credential string, steps []model.Step) error {
	if s == nil || s.URL == "" {
		return errors.New("gateway HTTP sink is not configured")
	}
	if credential == "" {
		return errors.New("gateway request credential is missing")
	}
	body, err := json.Marshal(internalStepsEnvelope{Steps: steps})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.URL, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("x-bindle-key", credential)
	client := s.Client
	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4<<10))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("private ingest returned HTTP %d", resp.StatusCode)
	}
	return nil
}
