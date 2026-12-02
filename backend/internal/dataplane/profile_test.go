package dataplane

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestProfileRegistrationValidation(t *testing.T) {
	registration := Registration{
		Schema:          ProfileSchemaV1,
		DataPlaneID:     "aws-prod-1",
		TenantID:        "tenant-a",
		Profile:         ProfileAWSDedicated,
		Region:          "us-west-2",
		IngestEndpoint:  "https://ingest.example.com",
		RegisteredAt:    time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC),
		ContractVersion: SchemaV1,
	}
	if err := registration.Validate(); err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(registration)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), "tenant-a") {
		t.Fatalf("registration leaked tenant in JSON: %s", raw)
	}
}

func TestProfileRegistrationRejectsUnsafeEndpoint(t *testing.T) {
	registration := Registration{
		Schema:          ProfileSchemaV1,
		DataPlaneID:     "aws-prod-1",
		TenantID:        "tenant-a",
		Profile:         ProfileAWSAccount,
		Region:          "us-west-2",
		IngestEndpoint:  "http://localhost:8080",
		RegisteredAt:    time.Now().UTC(),
		ContractVersion: SchemaV1,
	}
	if err := registration.Validate(); err == nil {
		t.Fatal("accepted a non-HTTPS remote endpoint")
	}
}

func TestHealthValidation(t *testing.T) {
	health := Health{
		Schema:          ProfileSchemaV1,
		DataPlaneID:     "local-dev",
		Profile:         ProfileLocal,
		State:           HealthDegraded,
		CheckedAt:       time.Now().UTC(),
		QueueLagSeconds: 4,
		ContractVersion: SchemaV1,
		FailureClass:    FailureQueue,
	}
	if err := health.Validate(); err != nil {
		t.Fatal(err)
	}
	health.State = "ready"
	if err := health.Validate(); err == nil {
		t.Fatal("accepted an unknown health state")
	}
}
