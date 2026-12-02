package api

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/alerts"
	"github.com/bindle-ai/bindle/backend/internal/control"
)

// AlertingStore manages alert rules, channels and history.
// Implemented by *control.Store.
type AlertingStore interface {
	ListAlertRules(ctx context.Context, tenant string) ([]alerts.Rule, error)
	CreateAlertRule(ctx context.Context, tenant, userID string, r alerts.Rule) (alerts.Rule, error)
	UpdateAlertRule(ctx context.Context, tenant, id string, r alerts.Rule) (alerts.Rule, error)
	ListAlertChannels(ctx context.Context, tenant string) ([]alerts.Channel, error)
	// Test deliveries: the API records a request, the alerts worker sends it
	// (the API never decrypts channel targets or secrets).
	RequestChannelTest(ctx context.Context, tenant, userID, channelID string) (control.ChannelTest, error)
	GetChannelTest(ctx context.Context, tenant, channelID, testID string) (control.ChannelTest, error)
	CreateAlertChannel(ctx context.Context, tenant, userID string, c alerts.Channel) (alerts.Channel, string, error)
	SetAlertChannelEnabled(ctx context.Context, tenant, id string, enabled bool) error
	DeleteAlertChannel(ctx context.Context, tenant, id string) error
	ListAlertEvents(ctx context.Context, tenant string, limit, offset int, since time.Time) ([]alerts.Event, int, error)
	UpdateAlertIncident(ctx context.Context, tenant, id string, status alerts.IncidentStatus, assignedTo, note string) (alerts.Incident, error)
	GetAlertIncident(ctx context.Context, tenant, id string) (alerts.Incident, error)
	ListIncidentTraces(ctx context.Context, tenant, id string, limit int) ([]string, error)
}

var (
	ruleIDRe      = regexp.MustCompile(`^ar_[0-9a-f]{20}$`)
	channelIDRe   = regexp.MustCompile(`^ch_[0-9a-f]{20}$`)
	channelTestRe = regexp.MustCompile(`^ct_[0-9a-f]{20}$`)
	incidentIDRe  = regexp.MustCompile(`^in_[0-9a-f]{20}$`)
)

func (s *Server) alertingAllowed(w http.ResponseWriter, r *http.Request, change bool) bool {
	if s.Alerting == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "alerting is not configured")
		return false
	}
	if change && !principalFrom(r.Context()).CanManageKeys() {
		writeError(w, http.StatusForbidden, "forbidden", "only owners and admins can change alerts")
		return false
	}
	return true
}

// alertingError maps store errors: validation messages are ours and safe.
func (s *Server) alertingError(w http.ResponseWriter, r *http.Request, err error, what string) {
	var inv *alerts.InvalidError
	switch {
	case errors.As(err, &inv):
		badRequest(w, inv.Msg)
	case errors.Is(err, control.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", what+" not found")
	default:
		s.storeError(w, r, err)
	}
}

func (s *Server) listAlertRules(w http.ResponseWriter, r *http.Request) {
	if !s.alertingAllowed(w, r, false) {
		return
	}
	rules, err := s.Alerting.ListAlertRules(r.Context(), tenantFrom(r.Context()))
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	if rules == nil {
		rules = []alerts.Rule{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"rules": rules})
}

type ruleBody struct {
	Kind          string   `json:"kind"`
	Threshold     *float64 `json:"threshold"`
	WindowMinutes *int     `json:"window_minutes"`
	MinRuns       int      `json:"min_runs"`
	Enabled       *bool    `json:"enabled"`
}

func (b ruleBody) rule() (alerts.Rule, bool) {
	if b.Threshold == nil || b.WindowMinutes == nil || b.Enabled == nil {
		return alerts.Rule{}, false
	}
	return alerts.Rule{Kind: b.Kind, Threshold: *b.Threshold, WindowMinutes: *b.WindowMinutes, MinRuns: b.MinRuns, Enabled: *b.Enabled}, true
}

func (s *Server) createAlertRule(w http.ResponseWriter, r *http.Request) {
	if !s.alertingAllowed(w, r, true) {
		return
	}
	var body ruleBody
	if !decodeBody(w, r, &body) {
		return
	}
	rule, ok := body.rule()
	if !ok {
		badRequest(w, "kind, threshold, window_minutes and enabled are required")
		return
	}
	p := principalFrom(r.Context())
	out, err := s.Alerting.CreateAlertRule(r.Context(), p.TenantID, p.UserID, rule)
	if err != nil {
		s.alertingError(w, r, err, "rule")
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (s *Server) updateAlertRule(w http.ResponseWriter, r *http.Request) {
	if !s.alertingAllowed(w, r, true) {
		return
	}
	id := r.PathValue("id")
	if !ruleIDRe.MatchString(id) {
		badRequest(w, "invalid rule id")
		return
	}
	var body ruleBody
	if !decodeBody(w, r, &body) {
		return
	}
	rule, ok := body.rule()
	if !ok {
		badRequest(w, "threshold, window_minutes and enabled are required")
		return
	}
	out, err := s.Alerting.UpdateAlertRule(r.Context(), tenantFrom(r.Context()), id, rule)
	if err != nil {
		s.alertingError(w, r, err, "rule")
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) listAlertChannels(w http.ResponseWriter, r *http.Request) {
	if !s.alertingAllowed(w, r, false) {
		return
	}
	chs, err := s.Alerting.ListAlertChannels(r.Context(), tenantFrom(r.Context()))
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	if chs == nil {
		chs = []alerts.Channel{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"channels": chs}) // Target and Secret are not serialized
}

func (s *Server) createAlertChannel(w http.ResponseWriter, r *http.Request) {
	if !s.alertingAllowed(w, r, true) {
		return
	}
	var body struct {
		Kind   string `json:"kind"`
		Name   string `json:"name"`
		Target string `json:"target"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	p := principalFrom(r.Context())
	ch, secret, err := s.Alerting.CreateAlertChannel(r.Context(), p.TenantID, p.UserID, alerts.Channel{Kind: body.Kind, Name: body.Name, Target: body.Target})
	if err != nil {
		s.alertingError(w, r, err, "channel")
		return
	}
	resp := map[string]any{"channel": ch}
	if secret != "" {
		resp["signing_secret"] = secret // shown once
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) channelID(w http.ResponseWriter, r *http.Request) (string, bool) {
	id := r.PathValue("id")
	if !channelIDRe.MatchString(id) {
		badRequest(w, "invalid channel id")
		return "", false
	}
	return id, true
}

func (s *Server) setAlertChannelState(w http.ResponseWriter, r *http.Request) {
	if !s.alertingAllowed(w, r, true) {
		return
	}
	id, ok := s.channelID(w, r)
	if !ok {
		return
	}
	var body struct {
		Enabled *bool `json:"enabled"`
	}
	if !decodeBody(w, r, &body) {
		return
	}
	if body.Enabled == nil {
		badRequest(w, "enabled is required")
		return
	}
	if err := s.Alerting.SetAlertChannelEnabled(r.Context(), tenantFrom(r.Context()), id, *body.Enabled); err != nil {
		s.alertingError(w, r, err, "channel")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) deleteAlertChannel(w http.ResponseWriter, r *http.Request) {
	if !s.alertingAllowed(w, r, true) {
		return
	}
	id, ok := s.channelID(w, r)
	if !ok {
		return
	}
	if err := s.Alerting.DeleteAlertChannel(r.Context(), tenantFrom(r.Context()), id); err != nil {
		s.alertingError(w, r, err, "channel")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// testAlertChannel records a test delivery; the alerts worker sends it
// within seconds. Poll getChannelTest for the result.
func (s *Server) testAlertChannel(w http.ResponseWriter, r *http.Request) {
	if !s.alertingAllowed(w, r, true) {
		return
	}
	id, ok := s.channelID(w, r)
	if !ok {
		return
	}
	p := principalFrom(r.Context())
	t, err := s.Alerting.RequestChannelTest(r.Context(), p.TenantID, p.UserID, id)
	if err != nil {
		s.alertingError(w, r, err, "channel")
		return
	}
	writeJSON(w, http.StatusAccepted, t)
}

// getChannelTest returns a test delivery's status: pending, running, ok or
// failed (with a message that is safe to show).
func (s *Server) getChannelTest(w http.ResponseWriter, r *http.Request) {
	if !s.alertingAllowed(w, r, false) {
		return
	}
	id, ok := s.channelID(w, r)
	if !ok {
		return
	}
	testID := r.PathValue("test")
	if !channelTestRe.MatchString(testID) {
		badRequest(w, "invalid test id")
		return
	}
	t, err := s.Alerting.GetChannelTest(r.Context(), tenantFrom(r.Context()), id, testID)
	if err != nil {
		s.alertingError(w, r, err, "test")
		return
	}
	writeJSON(w, http.StatusOK, t)
}

func (s *Server) listAlertEvents(w http.ResponseWriter, r *http.Request) {
	if !s.alertingAllowed(w, r, false) {
		return
	}
	const pageSize = 10
	name := r.URL.Query().Get("window")
	if name == "" {
		name = "24h"
	}
	win, ok := overviewWindows[name]
	if !ok {
		badRequest(w, "window must be 24h, 7d or 30d")
		return
	}
	page := 1
	if raw := r.URL.Query().Get("page"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 10000 {
			badRequest(w, "page must be a positive integer")
			return
		}
		page = n
	}
	evs, total, err := s.Alerting.ListAlertEvents(r.Context(), tenantFrom(r.Context()), pageSize, (page-1)*pageSize, s.now().Add(-win.window))
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	if total > 0 && (page-1)*pageSize >= total {
		page = (total-1)/pageSize + 1
		evs, total, err = s.Alerting.ListAlertEvents(r.Context(), tenantFrom(r.Context()), pageSize, (page-1)*pageSize, s.now().Add(-win.window))
		if err != nil {
			s.storeError(w, r, err)
			return
		}
	}
	if evs == nil {
		evs = []alerts.Event{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"window":    name,
		"events":    evs,
		"page":      page,
		"page_size": pageSize,
		"total":     total,
	})
}

type alertIncidentActionBody struct {
	Action string `json:"action"`
	Note   string `json:"note"`
}

func (s *Server) updateAlertIncident(w http.ResponseWriter, r *http.Request) {
	if !s.alertingAllowed(w, r, false) {
		return
	}
	id := r.PathValue("id")
	if !incidentIDRe.MatchString(id) {
		badRequest(w, "invalid incident ID")
		return
	}
	var body alertIncidentActionBody
	if !decodeBody(w, r, &body) {
		return
	}
	var status alerts.IncidentStatus
	switch body.Action {
	case "acknowledge":
		status = alerts.IncidentAcknowledged
	case "review":
		status = alerts.IncidentInReview
	case "fix":
		status = alerts.IncidentFixed
	case "close":
		status = alerts.IncidentClosed
	case "mute":
		status = alerts.IncidentMuted
	case "reopen":
		status = alerts.IncidentOpen
	default:
		badRequest(w, "action must be acknowledge, review, fix, close, mute or reopen")
		return
	}
	p := principalFrom(r.Context())
	assignedTo := p.Email
	if assignedTo == "" {
		assignedTo = p.UserID
	}
	if assignedTo == "" {
		assignedTo = "local developer"
	}
	out, err := s.Alerting.UpdateAlertIncident(r.Context(), p.TenantID, id, status, assignedTo, strings.TrimSpace(body.Note))
	if err != nil {
		s.alertingError(w, r, err, "incident")
		return
	}
	writeJSON(w, http.StatusOK, out)
}
