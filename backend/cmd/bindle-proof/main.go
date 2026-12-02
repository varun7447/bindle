// Command bindle-proof verifies exported Bindle Proof Packs without network
// access. The verifier intentionally uses the same proof package as the API
// so the offline result cannot drift from the server-side validation.
//
//	bindle-proof verify proof.json
//	bindle-proof gate proof.json
//	bindle-proof gate --policy release-policy.json proof.json
//	bindle-proof verify - < proof.json
//	bindle-proof attest --private-key ci.key --signer release-ci --out attestation.json proof.json
//	bindle-proof verify-attestation attestation.json
//	bindle-proof episode --out episode.json proof.json
//	bindle-proof verify-episode episode.json
//	bindle-proof replay-diff expected.json actual.json
package main

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"github.com/bindle-ai/bindle/backend/internal/proof"
	"github.com/bindle-ai/bindle/backend/internal/replay"
)

func main() {
	if err := run(os.Args[1:], os.Stdout, os.Stderr); err != nil {
		fmt.Fprintln(os.Stderr, "bindle-proof:", err)
		os.Exit(2)
	}
}

func usage() error {
	return errors.New("usage: bindle-proof verify <proof.json|-> | gate [--policy <policy.json>] <proof.json|-> | attest --private-key <file> --signer <id> [--out <file>] <proof.json> | episode [--out <file>] [--replay-report <file>] <proof.json> | replay-diff <expected.json> <actual.json> | [verify-attestation|gate-attestation] <attestation.json> | verify-episode <episode.json> | keygen")
}

func run(args []string, out, errOut io.Writer) error {
	if len(args) == 0 {
		return usage()
	}
	switch args[0] {
	case "verify":
		if len(args) != 2 {
			return usage()
		}
		return runProofGate(args[0], args[1], out)
	case "gate":
		return runGate(args[1:], out, errOut)
	case "keygen":
		if len(args) != 1 {
			return usage()
		}
		_, privateKey, err := ed25519.GenerateKey(rand.Reader)
		if err != nil {
			return fmt.Errorf("generate Ed25519 key: %w", err)
		}
		_, _ = fmt.Fprintln(out, base64.StdEncoding.EncodeToString(privateKey))
		return nil
	case "attest":
		return runAttest(args[1:], out, errOut)
	case "episode":
		return runEpisode(args[1:], out, errOut)
	case "replay-diff":
		return runReplayDiff(args[1:], out)
	case "verify-attestation", "gate-attestation":
		if len(args) != 2 {
			return usage()
		}
		att, err := readAttestation(args[1])
		if err != nil {
			return err
		}
		if err := proof.VerifyAttestation(att); err != nil {
			return err
		}
		if args[0] == "gate-attestation" && (att.Completeness != "complete" || att.Decision != "approved") {
			return fmt.Errorf("attestation gate failed: completeness is %s and decision is %s", att.Completeness, att.Decision)
		}
		_, _ = fmt.Fprintf(out, "valid attestation %s for proof %s\n", att.AttestationID, att.ProofID)
		return nil
	case "verify-episode":
		if len(args) != 2 {
			return usage()
		}
		episode, err := readEpisode(args[1])
		if err != nil {
			return err
		}
		if err := proof.VerifyEpisode(episode); err != nil {
			return err
		}
		_, _ = fmt.Fprintf(out, "valid episode %s for proof %s\n", episode.EpisodeID, episode.ProofID)
		return nil
	default:
		return usage()
	}
}

func runProofGate(command, path string, out io.Writer) error {
	var input io.Reader
	var closeInput io.Closer
	if path == "-" {
		input = os.Stdin
	} else {
		file, err := os.Open(path)
		if err != nil {
			return fmt.Errorf("open proof pack: %w", err)
		}
		input = file
		closeInput = file
	}
	if closeInput != nil {
		defer closeInput.Close()
	}
	pack, err := decodeAndVerify(input)
	if err != nil {
		return err
	}
	if command == "gate" {
		if pack.Completeness != "complete" {
			return fmt.Errorf("proof gate failed: completeness is %s", pack.Completeness)
		}
		if pack.Decision.Status != "approved" {
			return fmt.Errorf("proof gate failed: decision is %s", pack.Decision.Status)
		}
		fmt.Fprintf(out, "release approved by proof %s\n", pack.ProofID)
		return nil
	}
	fmt.Fprintf(out, "valid proof %s (%s, schema %s)\n", pack.ProofID, pack.Completeness, pack.Schema)
	return nil
}

func runGate(args []string, out, errOut io.Writer) error {
	flags := flag.NewFlagSet("gate", flag.ContinueOnError)
	flags.SetOutput(errOut)
	policyPath := flags.String("policy", "", "path to a bindle.proof-policy/v1 JSON policy profile")
	requireEvaluations := flags.Bool("require-evals", false, "require at least one deterministic evaluation")
	requireContract := flags.Bool("require-contract", false, "require complete contract evidence")
	requireOutcomes := flags.Bool("require-outcomes", false, "require observed business outcomes")
	requireApproval := flags.Bool("require-approval", false, "require an identified human approver")
	requireNoDrift := flags.Bool("require-no-drift", false, "require complete contract evidence with no drift")
	requireProcessSafety := flags.Bool("require-process-safety", false, "require contract evidence and a passing safety evaluator")
	requireRecoverability := flags.Bool("require-recoverability", false, "require a passing recoverability evaluator")
	if err := flags.Parse(args); err != nil {
		return usage()
	}
	if flags.NArg() != 1 {
		return usage()
	}
	pack, err := readProof(flags.Arg(0))
	if err != nil {
		return err
	}
	if pack.Completeness != "complete" || pack.Decision.Status != "approved" {
		return fmt.Errorf("proof gate failed: completeness is %s and decision is %s", pack.Completeness, pack.Decision.Status)
	}
	policy := proof.Policy{}
	if strings.TrimSpace(*policyPath) != "" {
		profile, err := readPolicyProfile(*policyPath)
		if err != nil {
			return err
		}
		policy = profile.Rules
	}
	// Flags remain supported for compatibility and can tighten a profile in a
	// one-off invocation without mutating the checked-in policy file.
	policy.RequireEvaluations = policy.RequireEvaluations || *requireEvaluations
	policy.RequireContract = policy.RequireContract || *requireContract
	policy.RequireOutcomes = policy.RequireOutcomes || *requireOutcomes
	policy.RequireApproval = policy.RequireApproval || *requireApproval
	policy.RequireNoDrift = policy.RequireNoDrift || *requireNoDrift
	policy.RequireProcessSafety = policy.RequireProcessSafety || *requireProcessSafety
	policy.RequireRecoverability = policy.RequireRecoverability || *requireRecoverability
	failures := proof.PolicyFailures(pack, policy)
	if len(failures) > 0 {
		return fmt.Errorf("proof gate failed: %s", policyFailureText(failures))
	}
	_, _ = fmt.Fprintf(out, "release approved by proof %s\n", pack.ProofID)
	return nil
}

func readPolicyProfile(path string) (proof.PolicyProfile, error) {
	var profile proof.PolicyProfile
	data, err := os.ReadFile(path)
	if err != nil {
		return profile, fmt.Errorf("open policy profile: %w", err)
	}
	dec := json.NewDecoder(strings.NewReader(string(data)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&profile); err != nil {
		return profile, fmt.Errorf("decode policy profile: %w", err)
	}
	var trailing any
	if err := dec.Decode(&trailing); err != io.EOF {
		if err == nil {
			return profile, errors.New("decode policy profile: multiple JSON values")
		}
		return profile, fmt.Errorf("decode policy profile: trailing data: %w", err)
	}
	if profile.Schema != proof.PolicySchemaV1 {
		return profile, fmt.Errorf("policy profile: unsupported schema %q", profile.Schema)
	}
	if strings.TrimSpace(profile.Name) == "" {
		return profile, errors.New("policy profile: name is required")
	}
	return profile, nil
}

func policyFailureText(failures []proof.PolicyFailure) string {
	parts := make([]string, 0, len(failures))
	for _, failure := range failures {
		parts = append(parts, failure.Rule+": "+failure.Reason)
	}
	return strings.Join(parts, "; ")
}

func runAttest(args []string, out, errOut io.Writer) error {
	flags := flag.NewFlagSet("attest", flag.ContinueOnError)
	flags.SetOutput(errOut)
	privatePath := flags.String("private-key", "", "path to a base64, hex or raw Ed25519 private key")
	signerID := flags.String("signer", "", "stable CI signer identifier")
	outputPath := flags.String("out", "-", "attestation output path, or - for stdout")
	if err := flags.Parse(args); err != nil {
		return usage()
	}
	if flags.NArg() != 1 || *privatePath == "" || strings.TrimSpace(*signerID) == "" {
		return usage()
	}
	pack, err := readProof(flags.Arg(0))
	if err != nil {
		return err
	}
	keyBytes, err := os.ReadFile(*privatePath)
	if err != nil {
		return fmt.Errorf("read private key: %w", err)
	}
	privateKey, err := parsePrivateKey(keyBytes)
	if err != nil {
		return err
	}
	att, err := proof.Sign(pack, privateKey, *signerID, time.Now().UTC())
	if err != nil {
		return err
	}
	var destination io.Writer = out
	if *outputPath != "-" {
		file, err := os.OpenFile(*outputPath, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
		if err != nil {
			return fmt.Errorf("open attestation output: %w", err)
		}
		defer file.Close()
		destination = file
	}
	encoder := json.NewEncoder(destination)
	encoder.SetIndent("", "  ")
	if err := encoder.Encode(att); err != nil {
		return fmt.Errorf("write attestation: %w", err)
	}
	if *outputPath != "-" {
		_, _ = fmt.Fprintf(out, "wrote attestation %s for proof %s\n", att.AttestationID, att.ProofID)
	}
	return nil
}

func runEpisode(args []string, out, errOut io.Writer) error {
	flags := flag.NewFlagSet("episode", flag.ContinueOnError)
	flags.SetOutput(errOut)
	outputPath := flags.String("out", "-", "episode output path, or - for stdout")
	replayPath := flags.String("replay-report", "", "payload-free replay report to bind to the episode")
	if err := flags.Parse(args); err != nil {
		return usage()
	}
	if flags.NArg() != 1 {
		return usage()
	}
	pack, err := readProof(flags.Arg(0))
	if err != nil {
		return err
	}
	episode, err := proof.BuildEpisode(pack)
	if err != nil {
		return err
	}
	if *replayPath != "" {
		report, err := readReplayReport(*replayPath)
		if err != nil {
			return err
		}
		episode, err = proof.AttachReplay(episode, report)
		if err != nil {
			return err
		}
	}
	var destination io.Writer = out
	if *outputPath != "-" {
		file, err := os.OpenFile(*outputPath, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
		if err != nil {
			return fmt.Errorf("open episode output: %w", err)
		}
		defer file.Close()
		destination = file
	}
	encoder := json.NewEncoder(destination)
	encoder.SetIndent("", "  ")
	if err := encoder.Encode(episode); err != nil {
		return fmt.Errorf("write episode: %w", err)
	}
	if *outputPath != "-" {
		_, _ = fmt.Fprintf(out, "wrote episode %s for proof %s\n", episode.EpisodeID, episode.ProofID)
	}
	return nil
}

func runReplayDiff(args []string, out io.Writer) error {
	if len(args) != 2 {
		return usage()
	}
	expected, err := readReplaySteps(args[0])
	if err != nil {
		return err
	}
	actual, err := readReplaySteps(args[1])
	if err != nil {
		return err
	}
	report := replay.Compare(expected, actual)
	encoder := json.NewEncoder(out)
	encoder.SetIndent("", "  ")
	if err := encoder.Encode(report); err != nil {
		return fmt.Errorf("write replay report: %w", err)
	}
	return nil
}

func readProof(path string) (proof.Pack, error) {
	var input io.Reader
	var closeInput io.Closer
	if path == "-" {
		input = os.Stdin
	} else {
		file, err := os.Open(path)
		if err != nil {
			return proof.Pack{}, fmt.Errorf("open proof pack: %w", err)
		}
		input, closeInput = file, file
	}
	if closeInput != nil {
		defer closeInput.Close()
	}
	return decodeAndVerify(input)
}

func readAttestation(path string) (proof.Attestation, error) {
	file, err := os.Open(path)
	if err != nil {
		return proof.Attestation{}, fmt.Errorf("open attestation: %w", err)
	}
	defer file.Close()
	var att proof.Attestation
	decoder := json.NewDecoder(file)
	if err := decoder.Decode(&att); err != nil {
		return att, fmt.Errorf("read attestation: %w", err)
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		if err == nil {
			return att, errors.New("read attestation: multiple JSON values")
		}
		return att, fmt.Errorf("read attestation: %w", err)
	}
	return att, nil
}

func readEpisode(path string) (proof.EpisodePack, error) {
	file, err := os.Open(path)
	if err != nil {
		return proof.EpisodePack{}, fmt.Errorf("open episode: %w", err)
	}
	defer file.Close()
	var episode proof.EpisodePack
	decoder := json.NewDecoder(file)
	if err := decoder.Decode(&episode); err != nil {
		return episode, fmt.Errorf("read episode: %w", err)
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		if err == nil {
			return episode, errors.New("read episode: multiple JSON values")
		}
		return episode, fmt.Errorf("read episode: %w", err)
	}
	return episode, nil
}

func readReplayReport(path string) (replay.Report, error) {
	file, err := os.Open(path)
	if err != nil {
		return replay.Report{}, fmt.Errorf("open replay report: %w", err)
	}
	defer file.Close()
	var report replay.Report
	if err := json.NewDecoder(file).Decode(&report); err != nil {
		return report, fmt.Errorf("read replay report: %w", err)
	}
	return report, nil
}

func readReplaySteps(path string) ([]replay.Step, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("open replay steps: %w", err)
	}
	defer file.Close()
	var steps []replay.Step
	if err := json.NewDecoder(file).Decode(&steps); err != nil {
		return nil, fmt.Errorf("read replay steps: %w", err)
	}
	return steps, nil
}

func parsePrivateKey(input []byte) (ed25519.PrivateKey, error) {
	raw := []byte(strings.TrimSpace(string(input)))
	if len(raw) == ed25519.PrivateKeySize {
		return ed25519.PrivateKey(raw), nil
	}
	if decoded, err := base64.StdEncoding.DecodeString(string(raw)); err == nil && len(decoded) == ed25519.PrivateKeySize {
		return ed25519.PrivateKey(decoded), nil
	}
	if decoded, err := hex.DecodeString(string(raw)); err == nil && len(decoded) == ed25519.PrivateKeySize {
		return ed25519.PrivateKey(decoded), nil
	}
	return nil, errors.New("invalid Ed25519 private key: expected 64 raw bytes, base64 or hex")
}

func verifyInput(input io.Reader, out io.Writer) error {
	pack, err := decodeAndVerify(input)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "valid proof %s (%s, schema %s)\n", pack.ProofID, pack.Completeness, pack.Schema)
	return nil
}

func decodeAndVerify(input io.Reader) (proof.Pack, error) {
	var pack proof.Pack
	decoder := json.NewDecoder(input)
	if err := decoder.Decode(&pack); err != nil {
		return pack, fmt.Errorf("read proof pack: %w", err)
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		if err == nil {
			return pack, errors.New("read proof pack: multiple JSON values")
		}
		return pack, fmt.Errorf("read proof pack: %w", err)
	}
	if err := proof.Verify(pack); err != nil {
		return pack, err
	}
	return pack, nil
}
