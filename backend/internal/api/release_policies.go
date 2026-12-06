package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/control"
	"github.com/bindle-ai/bindle/backend/internal/proof"
)

// ReleasePolicyStore is the tenant-scoped persistence contract for reusable
// release policies and their explicit exceptions.
type ReleasePolicyStore interface {
	ListReleasePolicies(context.Context, string) ([]control.ReleasePolicy, error)
	CreateReleasePolicy(context.Context, string, string, control.ReleasePolicy) (control.ReleasePolicy, error)
	GetReleasePolicy(context.Context, string, string) (control.ReleasePolicy, error)
	ListReleasePolicyExceptions(context.Context, string, string) ([]control.ReleasePolicyException, error)
	AddReleasePolicyException(context.Context, string, string, string, string, string, time.Time) (control.ReleasePolicyException, error)
}

var releasePolicyIDRe = regexp.MustCompile(`^pol_[0-9a-f]{20}$`)

func (s *Server) releasePolicyRoutes(api *http.ServeMux) {
	api.HandleFunc("GET /api/release-policies", s.listReleasePolicies)
	api.HandleFunc("POST /api/release-policies", s.createReleasePolicy)
	api.HandleFunc("GET /api/release-policies/{id}", s.getReleasePolicy)
	api.HandleFunc("GET /api/release-policies/{id}/profile", s.getReleasePolicyProfile)
	api.HandleFunc("POST /api/release-policies/{id}/exceptions", s.addReleasePolicyException)
	api.HandleFunc("POST /api/release-policies/{id}/evaluate", s.evaluateReleasePolicy)
}

func (s *Server) releasePoliciesOn(w http.ResponseWriter) bool {
	if s.ReleasePolicies == nil {
		writeError(w, http.StatusServiceUnavailable, "unavailable", "release policy registry is not configured")
		return false
	}
	return true
}

func (s *Server) listReleasePolicies(w http.ResponseWriter, r *http.Request) {
	if !s.releasePoliciesOn(w) {
		return
	}
	policies, err := s.ReleasePolicies.ListReleasePolicies(r.Context(), tenantFrom(r.Context()))
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"policies": policies})
}

type releasePolicyBody struct {
	Name        string       `json:"name"`
	Version     int          `json:"version"`
	Schema      string       `json:"schema"`
	Description string       `json:"description"`
	Rules       proof.Policy `json:"rules"`
	Owner       string       `json:"owner"`
	ExpiresAt   *time.Time   `json:"expires_at"`
}

func (b releasePolicyBody) policy() (control.ReleasePolicy, error) {
	name, owner := strings.TrimSpace(b.Name), strings.TrimSpace(b.Owner)
	schema := strings.TrimSpace(b.Schema)
	if schema != proof.PolicySchemaV1 {
		return control.ReleasePolicy{}, errors.New("schema must be " + proof.PolicySchemaV1)
	}
	if name == "" || len(name) > 100 {
		return control.ReleasePolicy{}, errors.New("name must be 1 to 100 characters")
	}
	if b.Version < 1 {
		return control.ReleasePolicy{}, errors.New("version must be at least 1")
	}
	if owner == "" || len(owner) > 100 {
		return control.ReleasePolicy{}, errors.New("owner must be 1 to 100 characters")
	}
	if len(b.Description) > 500 {
		return control.ReleasePolicy{}, errors.New("description must be at most 500 characters")
	}
	if b.ExpiresAt != nil && !b.ExpiresAt.After(time.Now().UTC()) {
		return control.ReleasePolicy{}, errors.New("expires_at must be in the future")
	}
	rules, err := json.Marshal(b.Rules)
	if err != nil {
		return control.ReleasePolicy{}, err
	}
	return control.ReleasePolicy{Name: name, Version: b.Version, Schema: schema, Description: strings.TrimSpace(b.Description), Rules: rules, Owner: owner, ExpiresAt: b.ExpiresAt}, nil
}

func (s *Server) createReleasePolicy(w http.ResponseWriter, r *http.Request) {
	if !s.releasePoliciesOn(w) {
		return
	}
	if !principalFrom(r.Context()).CanManageKeys() {
		writeError(w, http.StatusForbidden, "forbidden", "only owners and admins can change release policies")
		return
	}
	var body releasePolicyBody
	if !decodeBodyLimit(w, r, &body, 32<<10) {
		return
	}
	policy, err := body.policy()
	if err != nil {
		badRequest(w, err.Error())
		return
	}
	p, err := s.ReleasePolicies.CreateReleasePolicy(r.Context(), tenantFrom(r.Context()), principalFrom(r.Context()).UserID, policy)
	if err != nil {
		if errors.Is(err, control.ErrDuplicate) {
			writeError(w, http.StatusConflict, "conflict", "that policy name and version already exists")
			return
		}
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"policy": p})
}

func (s *Server) getReleasePolicy(w http.ResponseWriter, r *http.Request) {
	if !s.releasePoliciesOn(w) {
		return
	}
	id := strings.ToLower(r.PathValue("id"))
	if !releasePolicyIDRe.MatchString(id) {
		badRequest(w, "invalid release policy ID")
		return
	}
	policy, err := s.ReleasePolicies.GetReleasePolicy(r.Context(), tenantFrom(r.Context()), id)
	if errors.Is(err, control.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "release policy not found")
		return
	}
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	exceptions, err := s.ReleasePolicies.ListReleasePolicyExceptions(r.Context(), tenantFrom(r.Context()), id)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"policy": policy, "exceptions": exceptions})
}

// getReleasePolicyProfile returns the exact repository/CI profile shape
// consumed by bindle-proof gate --policy. Keeping this projection separate
// from the registry metadata prevents CI from depending on API envelopes.
func (s *Server) getReleasePolicyProfile(w http.ResponseWriter, r *http.Request) {
	if !s.releasePoliciesOn(w) {
		return
	}
	id := strings.ToLower(r.PathValue("id"))
	if !releasePolicyIDRe.MatchString(id) {
		badRequest(w, "invalid release policy ID")
		return
	}
	policy, err := s.ReleasePolicies.GetReleasePolicy(r.Context(), tenantFrom(r.Context()), id)
	if errors.Is(err, control.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "release policy not found")
		return
	}
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	if policy.ExpiresAt != nil && !policy.ExpiresAt.After(s.now().UTC()) {
		writeError(w, http.StatusConflict, "expired", "release policy has expired")
		return
	}
	var rules proof.Policy
	if err := json.Unmarshal(policy.Rules, &rules); err != nil {
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, proof.PolicyProfile{
		Schema: policy.Schema,
		Name:   policy.Name,
		Rules:  rules,
	})
}

type releasePolicyExceptionBody struct {
	Scope     string    `json:"scope"`
	Reason    string    `json:"reason"`
	ExpiresAt time.Time `json:"expires_at"`
}

func (s *Server) addReleasePolicyException(w http.ResponseWriter, r *http.Request) {
	if !s.releasePoliciesOn(w) {
		return
	}
	if !principalFrom(r.Context()).CanManageKeys() {
		writeError(w, http.StatusForbidden, "forbidden", "only owners and admins can add policy exceptions")
		return
	}
	id := strings.ToLower(r.PathValue("id"))
	if !releasePolicyIDRe.MatchString(id) {
		badRequest(w, "invalid release policy ID")
		return
	}
	var body releasePolicyExceptionBody
	if !decodeBodyLimit(w, r, &body, 8<<10) {
		return
	}
	body.Scope, body.Reason = strings.TrimSpace(body.Scope), strings.TrimSpace(body.Reason)
	if body.Scope == "" || len(body.Scope) > 200 {
		badRequest(w, "scope must be 1 to 200 characters")
		return
	}
	if body.Reason == "" || len(body.Reason) > 500 {
		badRequest(w, "reason must be 1 to 500 characters")
		return
	}
	if !body.ExpiresAt.After(time.Now().UTC()) {
		badRequest(w, "expires_at must be in the future")
		return
	}
	policy, err := s.ReleasePolicies.GetReleasePolicy(r.Context(), tenantFrom(r.Context()), id)
	if errors.Is(err, control.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "release policy not found")
		return
	}
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	now := time.Now().UTC()
	if policy.ExpiresAt != nil {
		if !policy.ExpiresAt.After(now) {
			writeError(w, http.StatusConflict, "expired", "release policy has expired")
			return
		}
		if body.ExpiresAt.After(*policy.ExpiresAt) {
			badRequest(w, "exception expires after the release policy")
			return
		}
	}
	p := principalFrom(r.Context())
	exception, err := s.ReleasePolicies.AddReleasePolicyException(r.Context(), p.TenantID, p.UserID, id, body.Scope, body.Reason, body.ExpiresAt)
	if errors.Is(err, control.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "release policy not found")
		return
	}
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"exception": exception})
}

type releasePolicyEvaluationBody struct {
	ProofID     string `json:"proof_id"`
	ExceptionID string `json:"exception_id"`
}

// evaluateReleasePolicy applies the same deterministic proof-policy rules
// used by bindle-proof. An exception must be selected explicitly; merely
// having an available exception never changes a blocked decision.
func (s *Server) evaluateReleasePolicy(w http.ResponseWriter, r *http.Request) {
	if !s.releasePoliciesOn(w) || s.Proofs == nil {
		if s.Proofs == nil {
			writeError(w, http.StatusServiceUnavailable, "unavailable", "proof storage is not configured")
		}
		return
	}
	policyID := strings.ToLower(r.PathValue("id"))
	if !releasePolicyIDRe.MatchString(policyID) {
		badRequest(w, "invalid release policy ID")
		return
	}
	var body releasePolicyEvaluationBody
	if !decodeBodyLimit(w, r, &body, 8<<10) {
		return
	}
	body.ProofID = strings.ToLower(strings.TrimSpace(body.ProofID))
	if !proofIDRe.MatchString(body.ProofID) {
		badRequest(w, "invalid proof ID")
		return
	}
	policy, err := s.ReleasePolicies.GetReleasePolicy(r.Context(), tenantFrom(r.Context()), policyID)
	if errors.Is(err, control.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "release policy not found")
		return
	}
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	if policy.ExpiresAt != nil && !policy.ExpiresAt.After(s.now().UTC()) {
		writeError(w, http.StatusConflict, "expired", "release policy has expired")
		return
	}
	var rules proof.Policy
	if err := json.Unmarshal(policy.Rules, &rules); err != nil {
		s.storeError(w, r, err)
		return
	}
	record, err := s.Proofs.GetProof(r.Context(), tenantFrom(r.Context()), body.ProofID)
	if errors.Is(err, control.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "proof not found")
		return
	}
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	var pack proof.Pack
	if err := json.Unmarshal(record.Pack, &pack); err != nil {
		s.storeError(w, r, err)
		return
	}
	failures := proof.PolicyFailures(pack, rules)
	exceptions, err := s.ReleasePolicies.ListReleasePolicyExceptions(r.Context(), tenantFrom(r.Context()), policyID)
	if err != nil {
		s.storeError(w, r, err)
		return
	}
	now := s.now().UTC()
	matched := make([]control.ReleasePolicyException, 0, len(exceptions))
	var selected *control.ReleasePolicyException
	for i := range exceptions {
		exception := &exceptions[i]
		if !exception.ExpiresAt.After(now) || !releaseExceptionMatches(*exception, body.ProofID, pack.Comparison.ExperimentID) {
			continue
		}
		matched = append(matched, *exception)
		if exception.ID == body.ExceptionID {
			selected = exception
		}
	}
	decision := "passed"
	gatePassed := len(failures) == 0
	if len(failures) > 0 {
		decision = "blocked"
		if body.ExceptionID != "" {
			if selected == nil {
				badRequest(w, "exception is not active or does not cover this proof")
				return
			}
			decision = "exceptioned"
			gatePassed = true
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"policy": policy, "proof_id": body.ProofID, "decision": decision, "gate_passed": gatePassed,
		"failures": failures, "available_exceptions": matched,
		"applied_exception": selected,
	})
}

func releaseExceptionMatches(exception control.ReleasePolicyException, proofID, experimentID string) bool {
	switch exception.Scope {
	case "*", "all":
		return true
	case "proof:" + proofID:
		return true
	case "experiment:" + experimentID:
		return experimentID != ""
	default:
		return false
	}
}
