package evaluator

import (
	"crypto/ed25519"
	"testing"
	"time"
)

func sample() Result {
	score := 0.92
	return Result{
		Schema: SchemaV1, ResultID: "evr_0123456789abcdef0123",
		EvaluatorID: "refund-quality", EvaluatorVer: "2026-11-30",
		Dimension: "correctness",
		DatasetID: "ds_0123456789abcdef0123", DatasetRevision: 4,
		DatasetItemID: "0123456789abcdef0123456789abcdef", Agent: "refund-agent", Version: "v2",
		Passed: true, Score: &score, Reason: "refund policy followed",
		EvaluatedAt:    time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC),
		EvidenceSHA256: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
	}
}

func TestSignVerifyAndDigest(t *testing.T) {
	pub, private, err := NewKey()
	if err != nil {
		t.Fatal(err)
	}
	if len(pub) != ed25519.PublicKeySize {
		t.Fatalf("public key length = %d", len(pub))
	}
	signed, err := Sign(sample(), private)
	if err != nil {
		t.Fatal(err)
	}
	if err := Verify(signed); err != nil {
		t.Fatal(err)
	}
	digest, err := EvidenceDigest(signed)
	if err != nil || len(digest) != 64 {
		t.Fatalf("digest=%q err=%v", digest, err)
	}
	signed.Reason = "tampered"
	if err := Verify(signed); err == nil {
		t.Fatal("accepted a tampered evaluator result")
	}
}

func TestContractRejectsPayloadAndSubjectAmbiguity(t *testing.T) {
	in := sample()
	in.TraceID = "0123456789abcdef0123456789abcdef"
	if _, err := Sign(in, make(ed25519.PrivateKey, ed25519.PrivateKeySize)); err == nil {
		t.Fatal("accepted both dataset item and trace subjects")
	}
	in = sample()
	in.Score = new(float64)
	*in.Score = 1.1
	if _, err := Sign(in, make(ed25519.PrivateKey, ed25519.PrivateKeySize)); err == nil {
		t.Fatal("accepted an out-of-range score")
	}
	in = sample()
	in.DatasetRevision = 0
	if _, err := Sign(in, make(ed25519.PrivateKey, ed25519.PrivateKeySize)); err == nil {
		t.Fatal("accepted a dataset result without a revision")
	}
}
