# Bindle backend

Go services, one module (`github.com/bindle-ai/bindle/backend`), the standard library plus two direct dependencies: the PostgreSQL driver `lib/pq` and Anthropic's Go SDK (used only by step replay). Dependencies are pinned by `go.mod` and `go.sum` and downloaded at build time (not committed). Go 1.25 or newer; the container image builds all five binaries. On networks that can't reach `proxy.golang.org`, set `GOPROXY=direct`.

```bash
go vet ./... && go test ./...      # from this directory, or `make test-backend` from the repo root
```

Integration tests run when the local stack is up (`make up`) and these are set; each creates and removes its own database, indices and users:

```bash
set -a; . ../deploy/local/.env; set +a
BINDLE_POSTGRES_TEST_URL="postgres://bindle_owner:$POSTGRES_PASSWORD@127.0.0.1:5432/postgres?sslmode=disable" go test ./internal/control/
BINDLE_OPENSEARCH_TEST_URL=http://127.0.0.1:9200 BINDLE_OPENSEARCH_TEST_USER=admin \
  BINDLE_OPENSEARCH_TEST_PASSWORD="$OPENSEARCH_ADMIN_PASSWORD" go test ./internal/search/
```

## Services (`cmd/`)

| Binary | What it does |
|---|---|
| `bindle-ingest` | OTLP/HTTP edge: ingest key → tenant, decode, normalize, redact, cost, apply the tenant's SDK settings, then write OpenSearch (local) or Kinesis (AWS). Also serves `GET /v1/config` to SDKs. |
| `bindle-processor` | AWS only: reads the Kinesis stream and writes OpenSearch (payload offload, run summaries). |
| `bindle-api` | The console's API: runs, traces, steps, overview, insights, alerts, keys, SDK settings. Cognito sign-in. |
| `bindle-alerts` | Checks alert rules every minute and delivers to Slack, signed webhooks or email (SES). No listener. |
| `bindle-migrate` | One-off setup: OpenSearch indices, retention and users; control-plane schema and roles. Idempotent. |
| `bindle-proof` | Offline Proof Pack and Episode Pack verifier, release-attestation signer and gate. It performs no network calls. |
| `bindle-evaluator` | Customer-run evaluator helper: generate Ed25519 keys, sign payload-free results locally and submit signed envelopes to the console API. |

## Packages (`internal/`), by role

| Role | Packages |
|---|---|
| Ingest path | `ingest` (HTTP edge), `otlp` (protobuf/JSON decoding), `normalize` (framework conventions → steps), `redact` (server-side redaction), `cost` (price table), `ratelimit`, `pipeline` (batching), `sink`, `dataplane` (versioned normalized event contract), `stream` (Kinesis producer/consumer) |
| Storage | `search` (OpenSearch: writer, queries, setup), `payload` (large payloads in S3 or a directory), `query` (what the API reads), `model` (internal data types) |
| Control plane | `control` (PostgreSQL: tenants, users, keys, SDK settings, alert rules, stream leases, immutable Proof Packs and signed evaluator results; `migrations/`), `auth` (ingest key → tenant), `session` (console sign-in), `sdkconfig` (remote SDK settings) |
| API and alerts | `api` (HTTP handlers), `alerts` (rule evaluation and delivery), `proof` (deterministic payload-free Proof Pack builder and verifier), `evaluator` (signed customer-run evaluator result contract) |
| AWS | `awsv4` (SigV4 signing and credentials, standard library only) |

`pricing.example.json` is the price-table format; prices are never invented, so unknown models are reported as unknown cost. The internal `bindle.data.v1` contract is validated after authentication, normalization, redaction and pricing on the local path, and serialized on the Kinesis path. Both paths carry the same tenant and trace invariants; Kinesis additionally carries the stable idempotency key for at-least-once delivery.

Verify an exported Proof Pack in an isolated environment:

```bash
bindle-proof verify proof.json
cat proof.json | bindle-proof verify -
```

The command validates the `bindle.proof/v1` schema, canonical evidence hash,
proof ID and the rule that an incomplete pack cannot claim approval.

Use the release gate in CI when the pack must prove an approved release:

```bash
bindle-proof gate proof.json
# Optional stricter policy modes:
bindle-proof gate --require-evals --require-contract --require-outcomes --require-approval proof.json
```

The gate exits nonzero unless the pack is hash-valid, complete and explicitly
approved.

Create and verify a signed release attestation locally. Keep the generated
private key in the CI secret store:

```bash
bindle-proof keygen > ci-ed25519.key
bindle-proof attest --private-key ci-ed25519.key --signer release-ci --out attestation.json proof.json
bindle-proof verify-attestation attestation.json
bindle-proof gate-attestation attestation.json
bindle-proof episode --out episode.json proof.json
bindle-proof verify-episode episode.json
bindle-proof replay-diff expected-steps.json actual-steps.json > replay-report.json
bindle-proof episode --replay-report replay-report.json --out episode.json proof.json
```

The attestation contains no prompts or outputs; it binds the proof ID and
evidence hash to the release decision and the Ed25519 signature.

An Episode Pack adds payload-free reproduction references, trajectory counts,
failure attribution, permission evidence and a verification report:

```bash
bindle-proof episode proof.json > episode.json
bindle-proof verify-episode episode.json
```

The console API also exposes `GET /api/experiments/{id}/episode/export`.

For stricter process policies, add deterministic requirements to the proof
gate:

```bash
bindle-proof gate \
  --require-no-drift \
  --require-process-safety \
  --require-recoverability \
  proof.json
```

Evaluator overlap can be inspected with
`GET /api/datasets/{id}/evaluator-calibration`; it reports agreement only when
more than one independent evaluator covers the same subject and dimension.

Customer-run evaluators submit signed `bindle.evaluator/v1` envelopes to the
authenticated console API:

```text
POST /api/evaluator-results
GET  /api/evaluator-results/{result_id}
```

The API stores no evaluator payloads or model keys. It validates the Ed25519
signature, binds tenant identity to the session, checks dataset-item
references, and preserves the result as append-only evidence.

For a customer-run CI evaluator, keep the private key in the CI secret store
and use the helper without sending the key to Bindle:

```bash
bindle-evaluator keygen
BINDLE_EVALUATOR_PRIVATE_KEY=... bindle-evaluator sign result.json > signed.json
BINDLE_SESSION_TOKEN=... bindle-evaluator submit --endpoint "$BINDLE_CONSOLE_URL" signed.json
```
