package proof

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

const AttestationSchemaV1 = "bindle.release-attestation/v1"

// Attestation binds a release decision to one verified Proof Pack. It carries
// no prompts, outputs, secrets or tenant identifiers.
type Attestation struct {
	Schema         string `json:"schema"`
	AttestationID  string `json:"attestation_id"`
	ProofID        string `json:"proof_id"`
	EvidenceSHA256 string `json:"evidence_sha256"`
	Decision       string `json:"decision"`
	Completeness   string `json:"completeness"`
	SignerID       string `json:"signer_id"`
	PublicKey      string `json:"public_key"`
	IssuedAt       string `json:"issued_at"`
	Signature      string `json:"signature"`
}

type attestationPayload struct {
	Schema         string `json:"schema"`
	ProofID        string `json:"proof_id"`
	EvidenceSHA256 string `json:"evidence_sha256"`
	Decision       string `json:"decision"`
	Completeness   string `json:"completeness"`
	SignerID       string `json:"signer_id"`
	PublicKey      string `json:"public_key"`
	IssuedAt       string `json:"issued_at"`
}

// Sign creates an attestation over a verified proof. The caller owns the
// private key and may keep it in a CI secret store.
func Sign(pack Pack, privateKey ed25519.PrivateKey, signerID string, issuedAt time.Time) (Attestation, error) {
	if err := Verify(pack); err != nil {
		return Attestation{}, err
	}
	if len(privateKey) != ed25519.PrivateKeySize {
		return Attestation{}, errors.New("proof: invalid Ed25519 private key")
	}
	signerID = strings.TrimSpace(signerID)
	if signerID == "" {
		return Attestation{}, errors.New("proof: signer ID is required")
	}
	if issuedAt.IsZero() {
		return Attestation{}, errors.New("proof: issued-at time is required")
	}
	payload := attestationPayload{
		Schema: AttestationSchemaV1, ProofID: pack.ProofID, EvidenceSHA256: pack.EvidenceSHA256,
		Decision: pack.Decision.Status, Completeness: pack.Completeness, SignerID: signerID,
		PublicKey: base64.StdEncoding.EncodeToString(privateKey.Public().(ed25519.PublicKey)),
		IssuedAt:  issuedAt.UTC().Format(time.RFC3339Nano),
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return Attestation{}, fmt.Errorf("proof: canonicalize attestation: %w", err)
	}
	signature := ed25519.Sign(privateKey, body)
	sum := sha256.Sum256(body)
	return Attestation{
		Schema: payload.Schema, AttestationID: "att_" + hex.EncodeToString(sum[:])[:20],
		ProofID: payload.ProofID, EvidenceSHA256: payload.EvidenceSHA256,
		Decision: payload.Decision, Completeness: payload.Completeness, SignerID: payload.SignerID,
		PublicKey: payload.PublicKey, IssuedAt: payload.IssuedAt,
		Signature: base64.StdEncoding.EncodeToString(signature),
	}, nil
}

// VerifyAttestation verifies the embedded public key and signature without
// contacting Bindle.
func VerifyAttestation(att Attestation) error {
	if att.Schema != AttestationSchemaV1 {
		return fmt.Errorf("proof: unsupported attestation schema %q", att.Schema)
	}
	if !strings.HasPrefix(att.AttestationID, "att_") || len(att.AttestationID) != 24 {
		return errors.New("proof: invalid attestation ID")
	}
	if att.ProofID == "" || len(att.EvidenceSHA256) != 64 || att.SignerID == "" || att.IssuedAt == "" {
		return errors.New("proof: incomplete attestation")
	}
	if att.Decision == "" || att.Completeness == "" {
		return errors.New("proof: attestation decision is incomplete")
	}
	publicKey, err := base64.StdEncoding.DecodeString(att.PublicKey)
	if err != nil || len(publicKey) != ed25519.PublicKeySize {
		return errors.New("proof: invalid attestation public key")
	}
	signature, err := base64.StdEncoding.DecodeString(att.Signature)
	if err != nil || len(signature) != ed25519.SignatureSize {
		return errors.New("proof: invalid attestation signature")
	}
	if _, err := time.Parse(time.RFC3339Nano, att.IssuedAt); err != nil {
		return fmt.Errorf("proof: invalid attestation time: %w", err)
	}
	payload := attestationPayload{
		Schema: att.Schema, ProofID: att.ProofID, EvidenceSHA256: att.EvidenceSHA256,
		Decision: att.Decision, Completeness: att.Completeness, SignerID: att.SignerID,
		PublicKey: att.PublicKey, IssuedAt: att.IssuedAt,
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("proof: canonicalize attestation: %w", err)
	}
	sum := sha256.Sum256(body)
	if att.AttestationID != "att_"+hex.EncodeToString(sum[:])[:20] {
		return errors.New("proof: attestation ID does not match payload")
	}
	if !ed25519.Verify(ed25519.PublicKey(publicKey), body, signature) {
		return errors.New("proof: attestation signature does not match")
	}
	return nil
}
