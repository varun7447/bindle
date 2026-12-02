package dataplane

import (
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
)

const ProfileSchemaV1 = "bindle.data-plane.v1"

// Profile identifies the deployment boundary that owns normalized trace data.
// It is an internal contract; SDK behavior and OTLP payloads do not change.
type Profile string

const (
	ProfileLocal        Profile = "local"
	ProfileAWSAccount   Profile = "aws_single_account"
	ProfileAWSDedicated Profile = "aws_dedicated"
	ProfileSelfHosted   Profile = "self_hosted"
)

// Registration is the control-plane record for a data plane. TenantID is
// deliberately omitted from JSON: it comes from authenticated transport, not
// from a customer-controlled registration payload.
type Registration struct {
	Schema          string    `json:"schema"`
	DataPlaneID     string    `json:"data_plane_id"`
	TenantID        string    `json:"-"`
	Profile         Profile   `json:"profile"`
	Region          string    `json:"region,omitempty"`
	IngestEndpoint  string    `json:"ingest_endpoint,omitempty"`
	RetentionDays   int       `json:"retention_days"`
	RegisteredAt    time.Time `json:"registered_at"`
	ContractVersion string    `json:"contract_version"`
}

// Health is the payload-free liveness/readiness signal for a data plane.
type Health struct {
	Schema          string    `json:"schema"`
	DataPlaneID     string    `json:"data_plane_id"`
	Profile         Profile   `json:"profile"`
	State           string    `json:"state"`
	CheckedAt       time.Time `json:"checked_at"`
	LastAcceptedAt  time.Time `json:"last_accepted_at,omitempty"`
	QueueLagSeconds int       `json:"queue_lag_seconds,omitempty"`
	ContractVersion string    `json:"contract_version"`
	FailureClass    string    `json:"failure_class,omitempty"`
}

const (
	HealthHealthy     = "healthy"
	HealthDegraded    = "degraded"
	HealthUnavailable = "unavailable"
	HealthUnknown     = "unknown"
)

const (
	FailureNone          = ""
	FailureControl       = "control_plane"
	FailureStorage       = "storage"
	FailureQueue         = "queue"
	FailureIngest        = "ingest"
	FailureConfiguration = "configuration"
)

var dataPlaneIDRe = regexp.MustCompile(`^[a-z][a-z0-9_-]{2,63}$`)

func (r Registration) Validate() error {
	if r.Schema != ProfileSchemaV1 {
		return fmt.Errorf("dataplane: unsupported profile schema %q", r.Schema)
	}
	if !dataPlaneIDRe.MatchString(r.DataPlaneID) {
		return errors.New("dataplane: data_plane_id must be 3-64 lowercase characters")
	}
	if r.TenantID == "" {
		return errors.New("dataplane: authenticated tenant is required")
	}
	if !validProfile(r.Profile) {
		return fmt.Errorf("dataplane: unsupported profile %q", r.Profile)
	}
	if r.RegisteredAt.IsZero() {
		return errors.New("dataplane: registered_at is required")
	}
	if r.ContractVersion == "" {
		return errors.New("dataplane: contract_version is required")
	}
	if r.RetentionDays != 0 && (r.RetentionDays < 1 || r.RetentionDays > 3650) {
		return errors.New("dataplane: retention_days must be between 1 and 3650")
	}
	if r.Profile != ProfileLocal && r.Region == "" {
		return errors.New("dataplane: region is required for non-local profiles")
	}
	if r.IngestEndpoint != "" {
		if err := validateEndpoint(r.IngestEndpoint, r.Profile == ProfileLocal); err != nil {
			return err
		}
	}
	return nil
}

func (r Registration) EffectiveRetentionDays() int {
	if r.RetentionDays == 0 {
		return 30
	}
	return r.RetentionDays
}

func (h Health) Validate() error {
	if h.Schema != ProfileSchemaV1 {
		return fmt.Errorf("dataplane: unsupported health schema %q", h.Schema)
	}
	if !dataPlaneIDRe.MatchString(h.DataPlaneID) {
		return errors.New("dataplane: data_plane_id must be 3-64 lowercase characters")
	}
	if !validProfile(h.Profile) {
		return fmt.Errorf("dataplane: unsupported profile %q", h.Profile)
	}
	switch h.State {
	case HealthHealthy, HealthDegraded, HealthUnavailable, HealthUnknown:
	default:
		return fmt.Errorf("dataplane: unsupported health state %q", h.State)
	}
	if h.CheckedAt.IsZero() {
		return errors.New("dataplane: checked_at is required")
	}
	if h.QueueLagSeconds < 0 {
		return errors.New("dataplane: queue_lag_seconds cannot be negative")
	}
	if h.FailureClass != FailureNone && h.FailureClass != FailureControl &&
		h.FailureClass != FailureStorage && h.FailureClass != FailureQueue &&
		h.FailureClass != FailureIngest && h.FailureClass != FailureConfiguration {
		return fmt.Errorf("dataplane: unsupported failure class %q", h.FailureClass)
	}
	return nil
}

func validProfile(p Profile) bool {
	switch p {
	case ProfileLocal, ProfileAWSAccount, ProfileAWSDedicated, ProfileSelfHosted:
		return true
	default:
		return false
	}
}

func validateEndpoint(raw string, local bool) error {
	u, err := url.Parse(raw)
	if err != nil || u.User != nil || u.Host == "" || u.RawQuery != "" || u.Fragment != "" {
		return errors.New("dataplane: endpoint must be an absolute URL without credentials, query or fragment")
	}
	if u.Scheme != "https" && !(local && u.Scheme == "http") {
		return errors.New("dataplane: non-local endpoints must use https")
	}
	host := strings.ToLower(u.Hostname())
	if !local && (host == "localhost" || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".internal")) {
		return errors.New("dataplane: non-local endpoint cannot be local or internal")
	}
	return nil
}
