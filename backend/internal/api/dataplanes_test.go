package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/dataplane"
)

type fakeDataPlanes struct {
	records  []control.DataPlaneRecord
	tenant   string
	input    dataplane.Registration
	health   dataplane.Health
	assigned string
}

func (f *fakeDataPlanes) ListDataPlanes(_ context.Context, tenant string) ([]control.DataPlaneRecord, error) {
	f.tenant = tenant
	return f.records, nil
}

func (f *fakeDataPlanes) RegisterDataPlane(_ context.Context, tenant, _ string, in dataplane.Registration) (control.DataPlaneRecord, error) {
	f.tenant, f.input = tenant, in
	return control.DataPlaneRecord{
		TenantID: tenant, DataPlaneID: in.DataPlaneID, Schema: dataplane.ProfileSchemaV1,
		Profile: in.Profile, ContractVersion: in.ContractVersion, RegisteredAt: in.RegisteredAt,
		Health: dataplane.Health{
			Schema: dataplane.ProfileSchemaV1, DataPlaneID: in.DataPlaneID, Profile: in.Profile,
			State: dataplane.HealthUnknown, ContractVersion: in.ContractVersion,
		},
	}, nil
}

func (f *fakeDataPlanes) UpdateDataPlaneHealth(_ context.Context, tenant string, in dataplane.Health) (control.DataPlaneRecord, error) {
	f.tenant, f.health = tenant, in
	return control.DataPlaneRecord{TenantID: tenant, DataPlaneID: in.DataPlaneID}, nil
}

func (f *fakeDataPlanes) AssignDataPlane(_ context.Context, tenant, _ string, dataPlaneID string) (control.DataPlaneRecord, error) {
	f.tenant, f.assigned = tenant, dataPlaneID
	return control.DataPlaneRecord{TenantID: tenant, DataPlaneID: dataPlaneID, Assigned: true}, nil
}

type fakeManagementResolver map[string]control.MgmtPrincipal

func (f fakeManagementResolver) Resolve(_ context.Context, key string) (control.MgmtPrincipal, bool, error) {
	p, ok := f[key]
	return p, ok, nil
}

func TestDataPlaneAPIUsesAuthenticatedTenant(t *testing.T) {
	store := &fakeDataPlanes{records: []control.DataPlaneRecord{}}
	srv := &Server{
		DataPlanes: store,
		Sessions:   tokenResolver{"owner-a": "tenant-a", "owner-b": "tenant-b"},
		Now:        func() time.Time { return time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC) },
	}
	req := httptest.NewRequest(http.MethodGet, "/api/data-planes?tenant_id=tenant-b", nil)
	req.Header.Set("Authorization", "Bearer owner-a")
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || store.tenant != "tenant-a" {
		t.Fatalf("status=%d tenant=%q", rec.Code, store.tenant)
	}
}

func TestRegisterDataPlaneSetsTenantAndDefaultsTimestamp(t *testing.T) {
	store := &fakeDataPlanes{}
	srv := &Server{
		DataPlanes: store,
		Sessions:   tokenResolver{"owner-a": "tenant-a"},
		Now:        func() time.Time { return time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC) },
	}
	req := httptest.NewRequest(http.MethodPost, "/api/data-planes", strings.NewReader(`{
		"schema":"bindle.data-plane.v1",
		"data_plane_id":"local-dev",
		"profile":"local",
		"contract_version":"bindle.data.v1"
	}`))
	req.Header.Set("Authorization", "Bearer owner-a")
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
	if store.tenant != "tenant-a" || store.input.TenantID != "tenant-a" || store.input.RegisteredAt.IsZero() {
		t.Fatalf("registration was not authenticated/defaulted: %+v tenant=%q", store.input, store.tenant)
	}
}

func TestMemberCannotRegisterDataPlane(t *testing.T) {
	srv := &Server{
		DataPlanes: &fakeDataPlanes{},
		Sessions:   tokenResolver{"member-a": "tenant-a"},
	}
	req := httptest.NewRequest(http.MethodPost, "/api/data-planes", strings.NewReader(`{"data_plane_id":"local-dev"}`))
	req.Header.Set("Authorization", "Bearer member-a")
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
}

func TestOwnerCanAssignDataPlane(t *testing.T) {
	store := &fakeDataPlanes{}
	srv := &Server{
		DataPlanes: store,
		Sessions:   tokenResolver{"owner-a": "tenant-a"},
	}
	req := httptest.NewRequest(http.MethodPut, "/api/data-planes/prod-us-east-1/assignment", nil)
	req.Header.Set("Authorization", "Bearer owner-a")
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || store.tenant != "tenant-a" || store.assigned != "prod-us-east-1" {
		t.Fatalf("status=%d tenant=%q assigned=%q body=%s", rec.Code, store.tenant, store.assigned, rec.Body.String())
	}
}

func TestMemberCannotAssignDataPlane(t *testing.T) {
	srv := &Server{
		DataPlanes: &fakeDataPlanes{},
		Sessions:   tokenResolver{"member-a": "tenant-a"},
	}
	req := httptest.NewRequest(http.MethodPut, "/api/data-planes/prod-us-east-1/assignment", nil)
	req.Header.Set("Authorization", "Bearer member-a")
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
}

func TestDataPlaneHeartbeatUsesScopedManagementKey(t *testing.T) {
	store := &fakeDataPlanes{}
	srv := &Server{
		DataPlanes: store,
		MgmtResolver: fakeManagementResolver{
			"health-key": {TenantID: "tenant-a", KeyID: "mkey_health", Scopes: []string{control.ScopeDataPlaneHealth}},
			"wrong-key":  {TenantID: "tenant-a", KeyID: "mkey_other", Scopes: []string{control.ScopePassportWrite}},
		},
	}
	h := (&Server{DataPlanes: store, MgmtResolver: srv.MgmtResolver}).Handler()
	body := `{"schema":"bindle.data-plane.v1","data_plane_id":"other","profile":"local","state":"healthy","checked_at":"2026-12-01T12:00:00Z","contract_version":"bindle.data.v1"}`
	req := httptest.NewRequest(http.MethodPut, "/internal/data-planes/local-dev/health", strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer health-key")
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || store.tenant != "tenant-a" || store.health.DataPlaneID != "local-dev" {
		t.Fatalf("status=%d tenant=%q health=%+v", rec.Code, store.tenant, store.health)
	}

	req = httptest.NewRequest(http.MethodPut, "/internal/data-planes/local-dev/health", strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer wrong-key")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("wrong scope status=%d body=%s", rec.Code, rec.Body.String())
	}
}
