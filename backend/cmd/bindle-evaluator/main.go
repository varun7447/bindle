// Command bindle-evaluator signs and submits customer-run evaluator results.
//
// The evaluator runs outside Bindle. This command only signs the result
// envelope locally and, for submit, sends the payload-free signed envelope to
// the authenticated console API. It never handles a model-provider key.
//
//	bindle-evaluator keygen
//	BINDLE_EVALUATOR_PRIVATE_KEY=... bindle-evaluator sign result.json > signed.json
//	BINDLE_SESSION_TOKEN=... bindle-evaluator submit --endpoint https://console.example signed.json
package main

import (
	"bytes"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/evaluator"
)

const maxResultBytes = 64 << 10

var evaluatorHTTPDo = func(req *http.Request) (*http.Response, error) {
	return (&http.Client{Timeout: 30 * time.Second}).Do(req)
}

func main() {
	if err := run(os.Args[1:], os.Stdout, os.Stderr); err != nil {
		fmt.Fprintln(os.Stderr, "bindle-evaluator:", err)
		os.Exit(2)
	}
}

func run(args []string, out, errOut io.Writer) error {
	if len(args) == 0 {
		return usage()
	}
	switch args[0] {
	case "keygen":
		if len(args) != 1 {
			return usage()
		}
		return keygen(out)
	case "sign":
		return signResult(args[1:], out)
	case "submit":
		return submitResult(args[1:], out)
	default:
		return usage()
	}
}

func usage() error {
	return errors.New("usage: bindle-evaluator [keygen|sign|submit] ...")
}

func keygen(out io.Writer) error {
	publicKey, privateKey, err := evaluator.NewKey()
	if err != nil {
		return err
	}
	return writeJSON(out, map[string]string{
		"public_key":  base64.RawStdEncoding.EncodeToString(publicKey),
		"private_key": base64.RawStdEncoding.EncodeToString(privateKey),
	})
}

func signResult(args []string, out io.Writer) error {
	fs := flag.NewFlagSet("sign", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	key := fs.String("key", os.Getenv("BINDLE_EVALUATOR_PRIVATE_KEY"), "base64 raw Ed25519 private key (prefer BINDLE_EVALUATOR_PRIVATE_KEY)")
	if err := fs.Parse(args); err != nil || fs.NArg() != 1 {
		return errors.New("usage: bindle-evaluator sign <result.json|->")
	}
	privateKey, err := decodePrivateKey(*key)
	if err != nil {
		return err
	}
	result, err := readResult(fs.Arg(0))
	if err != nil {
		return err
	}
	signed, err := evaluator.Sign(result, privateKey)
	if err != nil {
		return err
	}
	return writeJSON(out, signed)
}

func submitResult(args []string, out io.Writer) error {
	fs := flag.NewFlagSet("submit", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	endpoint := fs.String("endpoint", os.Getenv("BINDLE_EVALUATOR_ENDPOINT"), "full evaluator endpoint or console base URL")
	token := fs.String("token", os.Getenv("BINDLE_SESSION_TOKEN"), "session bearer token (prefer BINDLE_SESSION_TOKEN)")
	if err := fs.Parse(args); err != nil || fs.NArg() != 1 {
		return errors.New("usage: bindle-evaluator submit --endpoint <url> <signed-result.json|->")
	}
	if strings.TrimSpace(*endpoint) == "" {
		return errors.New("submit: endpoint is required")
	}
	if strings.TrimSpace(*token) == "" {
		return errors.New("submit: BINDLE_SESSION_TOKEN or --token is required")
	}
	result, err := readResult(fs.Arg(0))
	if err != nil {
		return err
	}
	if err := evaluator.Verify(result); err != nil {
		return err
	}
	target := strings.TrimRight(strings.TrimSpace(*endpoint), "/")
	if !strings.HasSuffix(target, "/api/evaluator-results") {
		target += "/api/evaluator-results"
	}
	body, err := json.Marshal(result)
	if err != nil {
		return err
	}
	req, err := http.NewRequest(http.MethodPost, target, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("submit: endpoint: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(*token))
	req.Header.Set("Content-Type", "application/json")
	resp, err := evaluatorHTTPDo(req)
	if err != nil {
		return fmt.Errorf("submit: request: %w", err)
	}
	defer resp.Body.Close()
	responseBody, err := io.ReadAll(io.LimitReader(resp.Body, maxResultBytes+1))
	if err != nil {
		return fmt.Errorf("submit: response: %w", err)
	}
	if len(responseBody) > maxResultBytes {
		return errors.New("submit: response too large")
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("submit: API returned %s: %s", resp.Status, strings.TrimSpace(string(responseBody)))
	}
	_, err = out.Write(responseBody)
	if err == nil && (len(responseBody) == 0 || responseBody[len(responseBody)-1] != '\n') {
		_, err = io.WriteString(out, "\n")
	}
	return err
}

func readResult(name string) (evaluator.Result, error) {
	var input io.Reader = os.Stdin
	var closeInput io.Closer
	if name != "-" {
		file, err := os.Open(name)
		if err != nil {
			return evaluator.Result{}, fmt.Errorf("open result: %w", err)
		}
		input, closeInput = file, file
	}
	if closeInput != nil {
		defer closeInput.Close()
	}
	body, err := io.ReadAll(io.LimitReader(input, maxResultBytes+1))
	if err != nil {
		return evaluator.Result{}, fmt.Errorf("read result: %w", err)
	}
	if len(body) > maxResultBytes {
		return evaluator.Result{}, errors.New("result is larger than 64 KiB")
	}
	var result evaluator.Result
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&result); err != nil {
		return evaluator.Result{}, fmt.Errorf("read result JSON: %w", err)
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return evaluator.Result{}, errors.New("result must contain one JSON object")
	}
	return result, nil
}

func decodePrivateKey(encoded string) (ed25519.PrivateKey, error) {
	encoded = strings.TrimSpace(encoded)
	if encoded == "" {
		return nil, errors.New("sign: BINDLE_EVALUATOR_PRIVATE_KEY or --key is required")
	}
	key, err := base64.RawStdEncoding.DecodeString(encoded)
	if err != nil {
		key, err = base64.StdEncoding.DecodeString(encoded)
	}
	if err != nil || len(key) != ed25519.PrivateKeySize {
		return nil, errors.New("sign: private key must be base64-encoded Ed25519 private key")
	}
	return ed25519.PrivateKey(key), nil
}

func writeJSON(out io.Writer, value any) error {
	encoder := json.NewEncoder(out)
	encoder.SetIndent("", "  ")
	return encoder.Encode(value)
}
