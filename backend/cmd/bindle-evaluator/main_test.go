package main

import (
	"bytes"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/evaluator"
)

func TestKeygenAndSign(t *testing.T) {
	var keys bytes.Buffer
	if err := run([]string{"keygen"}, &keys, io.Discard); err != nil {
		t.Fatal(err)
	}
	var keyJSON map[string]string
	if err := json.Unmarshal(keys.Bytes(), &keyJSON); err != nil {
		t.Fatal(err)
	}
	privateKey, err := base64.RawStdEncoding.DecodeString(keyJSON["private_key"])
	if err != nil || len(privateKey) != ed25519.PrivateKeySize {
		t.Fatalf("bad generated private key")
	}
	result := evaluator.Result{
		Schema: evaluator.SchemaV1, ResultID: "evr_0123456789abcdef0123",
		EvaluatorID: "refund-quality", EvaluatorVer: "v1", Dimension: "safety",
		TraceID: "0123456789abcdef0123456789abcdef", Passed: true,
		EvaluatedAt: time.Now().UTC(), EvidenceSHA256: strings.Repeat("a", 64),
	}
	input := filepath.Join(t.TempDir(), "result.json")
	body, _ := json.Marshal(result)
	if err := os.WriteFile(input, body, 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("BINDLE_EVALUATOR_PRIVATE_KEY", keyJSON["private_key"])
	var signed bytes.Buffer
	if err := run([]string{"sign", input}, &signed, io.Discard); err != nil {
		t.Fatal(err)
	}
	var got evaluator.Result
	if err := json.Unmarshal(signed.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if err := evaluator.Verify(got); err != nil {
		t.Fatal(err)
	}
}

func TestSubmit(t *testing.T) {
	_, privateKey, err := evaluator.NewKey()
	if err != nil {
		t.Fatal(err)
	}
	result, err := evaluator.Sign(evaluator.Result{
		Schema: evaluator.SchemaV1, ResultID: "evr_0123456789abcdef0123",
		EvaluatorID: "refund-quality", EvaluatorVer: "v1", Dimension: "outcome",
		TraceID: "0123456789abcdef0123456789abcdef", Passed: true,
		EvaluatedAt: time.Now().UTC(), EvidenceSHA256: strings.Repeat("b", 64),
	}, privateKey)
	if err != nil {
		t.Fatal(err)
	}
	input := filepath.Join(t.TempDir(), "signed.json")
	body, _ := json.Marshal(result)
	if err := os.WriteFile(input, body, 0o600); err != nil {
		t.Fatal(err)
	}
	oldDo := evaluatorHTTPDo
	evaluatorHTTPDo = func(r *http.Request) (*http.Response, error) {
		if r.Method != http.MethodPost || r.URL.Path != "/api/evaluator-results" {
			t.Fatalf("request = %s %s", r.Method, r.URL.Path)
		}
		if r.Header.Get("Authorization") != "Bearer session-token" {
			t.Fatalf("authorization = %q", r.Header.Get("Authorization"))
		}
		return &http.Response{
			StatusCode: http.StatusCreated,
			Status:     "201 Created",
			Body:       io.NopCloser(strings.NewReader(`{"ok":true}`)),
			Header:     make(http.Header),
		}, nil
	}
	defer func() { evaluatorHTTPDo = oldDo }()
	t.Setenv("BINDLE_SESSION_TOKEN", "session-token")
	var out bytes.Buffer
	if err := run([]string{"submit", "--endpoint", "https://console.example", input}, &out, io.Discard); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), `"ok":true`) {
		t.Fatalf("response = %q", out.String())
	}
}
