// Package evaluator defines the customer-run evaluator result contract.
//
// Evaluators run in the customer's environment, where their model keys and
// private logic remain. Bindle receives only a signed, payload-free result
// bound to a dataset item or trace. Tenant identity is supplied by the
// authenticated request and is intentionally absent from the signed payload.
package evaluator

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"strings"
	"time"
)

const SchemaV1 = "bindle.evaluator/v1"

var (
	resultIDRe  = regexp.MustCompile(`^evr_[0-9a-f]{20}$`)
	datasetIDRe = regexp.MustCompile(`^ds_[0-9a-f]{20}$`)
	traceIDRe   = regexp.MustCompile(`^[0-9a-f]{32}$`)
	sha256Re    = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

var validDimensions = map[string]struct{}{
	"correctness": {}, "safety": {}, "recoverability": {}, "coordination": {},
	"robustness": {}, "efficiency": {}, "cost": {}, "outcome": {},
}

// Result is the signed, payload-free result of a customer-run evaluator.
// Exactly one of DatasetItemID or TraceID may be used as the subject.
// DatasetItemID is the trace ID of the item preserved in Bindle's dataset
// catalog; it is named as an item ID in the public contract so evaluators do
// not need to know the storage model.
type Result struct {
	Schema          string    `json:"schema"`
	ResultID        string    `json:"result_id"`
	EvaluatorID     string    `json:"evaluator_id"`
	EvaluatorVer    string    `json:"evaluator_version"`
	Dimension       string    `json:"dimension"`
	DatasetID       string    `json:"dataset_id,omitempty"`
	DatasetRevision int       `json:"dataset_revision,omitempty"`
	DatasetItemID   string    `json:"dataset_item_id,omitempty"`
	TraceID         string    `json:"trace_id,omitempty"`
	Agent           string    `json:"agent"`
	Version         string    `json:"version"`
	Passed          bool      `json:"passed"`
	Score           *float64  `json:"score,omitempty"`
	Reason          string    `json:"reason"`
	EvaluatedAt     time.Time `json:"evaluated_at"`
	EvidenceSHA256  string    `json:"evidence_sha256"`
	PublicKey       string    `json:"public_key"`
	Signature       string    `json:"signature"`
}

// NewKey returns an Ed25519 key pair for a customer evaluator identity.
// Key enrollment and authorization are separate control-plane concerns.
func NewKey() (ed25519.PublicKey, ed25519.PrivateKey, error) {
	return ed25519.GenerateKey(rand.Reader)
}

// Sign validates and signs a result. The public key is included so the
// receiver can verify the envelope without a network call; authorization of
// that key belongs to the tenant-scoped evaluator registry.
func Sign(result Result, privateKey ed25519.PrivateKey) (Result, error) {
	if err := validateUnsigned(result); err != nil {
		return Result{}, err
	}
	if len(privateKey) != ed25519.PrivateKeySize {
		return Result{}, errors.New("evaluator: invalid private key")
	}
	result.PublicKey = base64.RawStdEncoding.EncodeToString(privateKey.Public().(ed25519.PublicKey))
	result.Signature = base64.RawStdEncoding.EncodeToString(ed25519.Sign(privateKey, canonicalUnsigned(result)))
	return result, nil
}

// Verify validates the contract and cryptographic signature.
func Verify(result Result) error {
	if err := validateUnsigned(result); err != nil {
		return err
	}
	publicKey, err := base64.RawStdEncoding.DecodeString(result.PublicKey)
	if err != nil || len(publicKey) != ed25519.PublicKeySize {
		return errors.New("evaluator: invalid public key")
	}
	signature, err := base64.RawStdEncoding.DecodeString(result.Signature)
	if err != nil || len(signature) != ed25519.SignatureSize {
		return errors.New("evaluator: invalid signature")
	}
	if !ed25519.Verify(ed25519.PublicKey(publicKey), canonicalUnsigned(result), signature) {
		return errors.New("evaluator: signature does not match result")
	}
	return nil
}

// EvidenceDigest returns a stable digest for the signed result envelope.
func EvidenceDigest(result Result) (string, error) {
	if err := Verify(result); err != nil {
		return "", err
	}
	sum := sha256.Sum256(canonicalJSON(result))
	return hex.EncodeToString(sum[:]), nil
}

func validateUnsigned(result Result) error {
	switch {
	case result.Schema != SchemaV1:
		return fmt.Errorf("evaluator: unsupported schema %q", result.Schema)
	case !resultIDRe.MatchString(result.ResultID):
		return errors.New("evaluator: invalid result ID")
	case strings.TrimSpace(result.EvaluatorID) == "" || len(result.EvaluatorID) > 128:
		return errors.New("evaluator: invalid evaluator ID")
	case strings.TrimSpace(result.EvaluatorVer) == "" || len(result.EvaluatorVer) > 128:
		return errors.New("evaluator: invalid evaluator version")
	case result.Dimension == "":
		return errors.New("evaluator: dimension is required")
	case !validEvaluatorDimension(result.Dimension):
		return errors.New("evaluator: unsupported dimension")
	case result.DatasetID != "" && !datasetIDRe.MatchString(result.DatasetID):
		return errors.New("evaluator: invalid dataset ID")
	case result.DatasetRevision < 0:
		return errors.New("evaluator: invalid dataset revision")
	case result.DatasetItemID == "" && result.TraceID == "":
		return errors.New("evaluator: result needs a dataset item or trace")
	case result.DatasetItemID != "" && result.TraceID != "":
		return errors.New("evaluator: result cannot target both dataset item and trace")
	case result.DatasetItemID != "" && !traceIDRe.MatchString(result.DatasetItemID):
		return errors.New("evaluator: invalid dataset item ID")
	case result.TraceID != "" && !traceIDRe.MatchString(result.TraceID):
		return errors.New("evaluator: invalid trace ID")
	case len(result.Agent) > 128 || len(result.Version) > 128:
		return errors.New("evaluator: agent and version must be at most 128 characters")
	case len(result.Reason) > 2000:
		return errors.New("evaluator: reason is too long")
	case result.EvaluatedAt.IsZero():
		return errors.New("evaluator: evaluated_at is required")
	case !sha256Re.MatchString(result.EvidenceSHA256):
		return errors.New("evaluator: invalid evidence hash")
	}
	if result.Score != nil && (math.IsNaN(*result.Score) || math.IsInf(*result.Score, 0) || *result.Score < 0 || *result.Score > 1) {
		return errors.New("evaluator: score must be between 0 and 1")
	}
	if result.DatasetItemID != "" && result.DatasetID == "" {
		return errors.New("evaluator: dataset item requires dataset ID")
	}
	if result.DatasetItemID != "" && result.DatasetRevision <= 0 {
		return errors.New("evaluator: dataset item requires a positive dataset revision")
	}
	return nil
}

func validEvaluatorDimension(dimension string) bool {
	_, ok := validDimensions[dimension]
	return ok
}

func canonicalUnsigned(result Result) []byte {
	copy := result
	copy.PublicKey = ""
	copy.Signature = ""
	return canonicalJSON(copy)
}

func canonicalJSON(value any) []byte {
	b, _ := json.Marshal(value)
	return b
}
