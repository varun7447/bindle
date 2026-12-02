package api

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/alerts"
	"github.com/bindle-ai/bindle/backend/internal/control"
)

type fakeAlerting struct {
	tenants   []string
	channels  map[string]alerts.Channel
	tests     map[string]control.ChannelTest // by test ID
	testOf    map[string]string              // test ID -> "tenant/channel"
	lastSince time.Time
	lastPage  int
}

func (f *fakeAlerting) saw(t string) { f.tenants = append(f.tenants, t) }

func (f *fakeAlerting) ListAlertRules(_ context.Context, t string) ([]alerts.Rule, error) {
	f.saw(t)
	return alerts.DefaultRules(), nil
}
func (f *fakeAlerting) CreateAlertRule(_ context.Context, t, _ string, r alerts.Rule) (alerts.Rule, error) {
	f.saw(t)
	if err := alerts.ValidateRule(r); err != nil {
		return alerts.Rule{}, err
	}
	r.ID = "ar_00000000000000000001"
	return r, nil
}
func (f *fakeAlerting) UpdateAlertRule(_ context.Context, t, id string, r alerts.Rule) (alerts.Rule, error) {
	f.saw(t)
	return alerts.Rule{}, control.ErrNotFound
}
func (f *fakeAlerting) ListAlertChannels(_ context.Context, t string) ([]alerts.Channel, error) {
	f.saw(t)
	var out []alerts.Channel
	for _, c := range f.channels {
		out = append(out, c)
	}
	return out, nil
}

// The API must never ask for a decrypted channel: test deliveries run in
// the alerts worker. A fake that can't return one proves it doesn't.
func (f *fakeAlerting) RequestChannelTest(_ context.Context, t, _, channelID string) (control.ChannelTest, error) {
	f.saw(t)
	c, ok := f.channels[channelID]
	if !ok || c.TenantID != t {
		return control.ChannelTest{}, control.ErrNotFound
	}
	if f.tests == nil {
		f.tests, f.testOf = map[string]control.ChannelTest{}, map[string]string{}
	}
	id := "ct_00000000000000000001"
	f.tests[id] = control.ChannelTest{ID: id, Status: "pending"}
	f.testOf[id] = t + "/" + channelID
	return f.tests[id], nil
}
func (f *fakeAlerting) GetChannelTest(_ context.Context, t, channelID, testID string) (control.ChannelTest, error) {
	f.saw(t)
	ct, ok := f.tests[testID]
	if !ok || f.testOf[testID] != t+"/"+channelID {
		return control.ChannelTest{}, control.ErrNotFound
	}
	return ct, nil
}
func (f *fakeAlerting) CreateAlertChannel(_ context.Context, t, _ string, c alerts.Channel) (alerts.Channel, string, error) {
	f.saw(t)
	if err := alerts.ValidateChannel(c); err != nil {
		return alerts.Channel{}, "", err
	}
	c.ID, c.TenantID = "ch_00000000000000000001", t
	f.channels[c.ID] = c
	return c, "whsec_abc", nil
}
func (f *fakeAlerting) SetAlertChannelEnabled(_ context.Context, t, _ string, _ bool) error {
	f.saw(t)
	return nil
}
func (f *fakeAlerting) DeleteAlertChannel(_ context.Context, t, _ string) error {
	f.saw(t)
	return nil
}
func (f *fakeAlerting) ListAlertEvents(_ context.Context, t string, _ int, offset int, since time.Time) ([]alerts.Event, int, error) {
	f.saw(t)
	f.lastSince = since
	f.lastPage = offset/10 + 1
	return nil, 0, nil
}
func (f *fakeAlerting) UpdateAlertIncident(_ context.Context, t, id string, status alerts.IncidentStatus, assignedTo, note string) (alerts.Incident, error) {
	f.saw(t)
	if id != "in_00000000000000000001" {
		return alerts.Incident{}, control.ErrNotFound
	}
	return alerts.Incident{ID: id, TenantID: t, Status: status, AssignedTo: assignedTo, Note: note}, nil
}
func (f *fakeAlerting) GetAlertIncident(_ context.Context, t, id string) (alerts.Incident, error) {
	f.saw(t)
	if id != "in_00000000000000000001" {
		return alerts.Incident{}, control.ErrNotFound
	}
	return alerts.Incident{ID: id, TenantID: t, Summary: "Runaway loop"}, nil
}
func (f *fakeAlerting) ListIncidentTraces(_ context.Context, t, id string, _ int) ([]string, error) {
	f.saw(t)
	if id != "in_00000000000000000001" {
		return nil, control.ErrNotFound
	}
	return []string{strings.Repeat("a", 32)}, nil
}

func alertingServer(f *fakeAlerting) http.Handler {
	return (&Server{Store: &fakeStore{}, Alerting: f,
		Sessions: tokenResolver{"tok-a": "tenant-a", "member-tok": "tenant-a", "tok-b": "tenant-b"},
		Log:      slog.New(slog.NewTextHandler(io.Discard, nil))}).Handler()
}

const chID = "ch_00000000000000000001"

func TestAlertingEndpoints(t *testing.T) {
	f := &fakeAlerting{channels: map[string]alerts.Channel{}}
	h := alertingServer(f)
	if w, body := send(t, h, "GET", "/api/alert-rules", "member-tok", ""); w.Code != 200 || len(body["rules"].([]any)) != 2 {
		t.Fatalf("list rules %d %v", w.Code, body)
	}
	if w, _ := send(t, h, "POST", "/api/alert-rules", "member-tok", `{"kind":"run_cost","threshold":5,"window_minutes":60,"enabled":true}`); w.Code != 403 {
		t.Fatalf("member created a rule: %d", w.Code)
	}
	if w, _ := send(t, h, "POST", "/api/alert-rules", "tok-a", `{"kind":"run_cost","threshold":5,"window_minutes":60,"enabled":true}`); w.Code != 201 {
		t.Fatalf("create rule %d", w.Code)
	}
	w, body := send(t, h, "POST", "/api/alert-rules", "tok-a", `{"kind":"error_rate","threshold":3,"window_minutes":60,"enabled":true}`)
	if w.Code != 400 || !strings.Contains(body["error"].(map[string]any)["message"].(string), "error-rate threshold") {
		t.Fatalf("invalid rule %d %v", w.Code, body)
	}
	if w, _ := send(t, h, "POST", "/api/alert-rules", "tok-a", `{"kind":"run_cost","threshold":5,"window_minutes":60,"enabled":true,"tenant_id":"tenant-b"}`); w.Code != 400 {
		t.Fatalf("tenant_id in body accepted: %d", w.Code)
	}
	if w, _ := send(t, h, "PUT", "/api/alert-rules/ar_00000000000000000009", "tok-a", `{"threshold":5,"window_minutes":60,"enabled":true}`); w.Code != 404 {
		t.Fatalf("update missing %d", w.Code)
	}
	if w, _ := send(t, h, "PUT", "/api/alert-rules/../x", "tok-a", `{}`); w.Code == 200 {
		t.Fatal("bad id accepted")
	}

	w, body = send(t, h, "POST", "/api/alert-channels", "tok-a", `{"kind":"webhook","name":"ops","target":"https://example.com/hook"}`)
	if w.Code != 201 || body["signing_secret"] != "whsec_abc" {
		t.Fatalf("create channel %d %v", w.Code, body)
	}
	if w, _ := send(t, h, "POST", "/api/alert-channels", "tok-a", `{"kind":"webhook","name":"x","target":"https://169.254.169.254/"}`); w.Code != 400 {
		t.Fatalf("metadata URL accepted: %d", w.Code)
	}
	w, body = send(t, h, "GET", "/api/alert-channels", "tok-a", "")
	raw := w.Body.String()
	if w.Code != 200 || strings.Contains(raw, "example.com/hook") || strings.Contains(raw, "whsec") {
		t.Fatalf("channel list leaks target or secret: %s", raw)
	}
	if w, _ := send(t, h, "PUT", "/api/alert-channels/"+chID+"/state", "tok-a", `{"enabled":false}`); w.Code != 204 {
		t.Fatalf("state %d", w.Code)
	}
	if w, _ := send(t, h, "DELETE", "/api/alert-channels/"+chID, "member-tok", ""); w.Code != 403 {
		t.Fatalf("member deleted: %d", w.Code)
	}
	// Tenant B can't test-send tenant A's channel.
	if w, _ := send(t, h, "POST", "/api/alert-channels/"+chID+"/test", "tok-b", ""); w.Code != 404 {
		t.Fatalf("cross-tenant test %d", w.Code)
	}
	if w, _ := send(t, h, "GET", "/api/alert-events", "tok-a", ""); w.Code != 200 {
		t.Fatalf("events %d", w.Code)
	}
	if age := time.Since(f.lastSince); age < 23*time.Hour || age > 25*time.Hour {
		t.Fatalf("default alert window: %v", age)
	}
	w, body = send(t, h, "GET", "/api/alert-events?window=7d", "tok-a", "")
	if w.Code != 200 || body["window"] != "7d" || body["page"] != float64(1) || body["total"] != float64(0) {
		t.Fatalf("seven-day alert window %d %v", w.Code, body)
	}
	if age := time.Since(f.lastSince); age < 6*24*time.Hour+23*time.Hour || age > 7*24*time.Hour+time.Hour {
		t.Fatalf("seven-day since: %v", age)
	}
	if w, _ := send(t, h, "GET", "/api/alert-events?window=90d", "tok-a", ""); w.Code != 400 {
		t.Fatalf("invalid alert window %d", w.Code)
	}
	if w, _ := send(t, h, "GET", "/api/alert-events?page=0", "tok-a", ""); w.Code != 400 {
		t.Fatalf("invalid alert page %d", w.Code)
	}
	if w, _ := send(t, h, "POST", "/api/alert-incidents/in_00000000000000000001/actions", "member-tok", `{"action":"review"}`); w.Code != 200 {
		t.Fatalf("member reviewed incident: %d", w.Code)
	}
	if w, _ := send(t, h, "POST", "/api/alert-incidents/bad/actions", "tok-a", `{"action":"review"}`); w.Code != 400 {
		t.Fatalf("bad incident id accepted: %d", w.Code)
	}
	for _, tn := range f.tenants {
		if tn != "tenant-a" && tn != "tenant-b" {
			t.Fatalf("tenant %q", tn)
		}
	}
}

func TestAlertingTestSendIsQueued(t *testing.T) {
	f := &fakeAlerting{channels: map[string]alerts.Channel{
		chID: {ID: chID, TenantID: "tenant-a", Kind: "email", Name: "e", Target: "ops@example.com"},
	}}
	h := alertingServer(f)
	if w, _ := send(t, h, "POST", "/api/alert-channels/"+chID+"/test", "member-tok", ""); w.Code != 403 {
		t.Fatalf("member queued a test: %d", w.Code)
	}
	w, body := send(t, h, "POST", "/api/alert-channels/"+chID+"/test", "tok-a", "")
	if w.Code != 202 || body["status"] != "pending" {
		t.Fatalf("%d %v", w.Code, body)
	}
	id, _ := body["id"].(string)
	if w, body := send(t, h, "GET", "/api/alert-channels/"+chID+"/tests/"+id, "tok-a", ""); w.Code != 200 || body["status"] != "pending" {
		t.Fatalf("poll %d %v", w.Code, body)
	}
	// The worker records the outcome; the API reports it, safe message only.
	f.tests[id] = control.ChannelTest{ID: id, Status: "failed", Error: "email delivery is not configured on this deployment"}
	if w, body := send(t, h, "GET", "/api/alert-channels/"+chID+"/tests/"+id, "member-tok", ""); w.Code != 200 || body["status"] != "failed" ||
		body["error"] != "email delivery is not configured on this deployment" {
		t.Fatalf("result %d %v", w.Code, body)
	}
	// Another tenant can't read it; unknown channels and malformed IDs fail.
	if w, _ := send(t, h, "GET", "/api/alert-channels/"+chID+"/tests/"+id, "tok-b", ""); w.Code != 404 {
		t.Fatalf("cross-tenant poll %d", w.Code)
	}
	if w, _ := send(t, h, "POST", "/api/alert-channels/ch_00000000000000000009/test", "tok-a", ""); w.Code != 404 {
		t.Fatalf("unknown channel %d", w.Code)
	}
	if w, _ := send(t, h, "GET", "/api/alert-channels/"+chID+"/tests/nope", "tok-a", ""); w.Code != 400 {
		t.Fatalf("bad test id %d", w.Code)
	}
}

func TestAlertingUnconfigured(t *testing.T) {
	h := keysServer(&fakeKeys{})
	if w, _ := send(t, h, "GET", "/api/alert-rules", "tok-a", ""); w.Code != 503 {
		t.Fatalf("%d", w.Code)
	}
}
