# Architecture

```
agent + Bindle SDK ──OTLP/HTTP──► bindle-ingest ──► OpenSearch ◄── bindle-api ◄── console
   (redact #1)                    key → tenant        (traces)        │ Cognito sign-in
                                  normalize · redact #2               │
                                  cost · tenant settings              ▼
                                                        PostgreSQL (control plane):
                                                        tenants, users, keys, settings, alerts

optional gateway ──provider API──► OpenAI / Anthropic
       │
       └── authenticated tenant + provider response usage ──► normalized llm_call step
                                                               (local/self-hosted sink)
```

On AWS, ingest puts batches on Amazon Kinesis and `bindle-processor` writes OpenSearch; locally, ingest writes OpenSearch directly. Both paths apply the same internal `bindle.data.v1` contract after normalization, redaction and pricing; AWS serializes the envelope for delivery and local writes validate it at the sink boundary. `bindle-alerts` reads both stores and sends alerts.

## Design rules

1. **No host agent.** Apps send OTLP directly. A collector is optional, for regulated tenants (`deploy/otel-collector`).
2. **Thin SDK, smart server.** Normalization, prices and redaction rules live server-side, so customers never redeploy for them.
3. **Never break the customer's agent.** The SDK exports asynchronously with a bounded queue, swallows its own errors and is a no-op without a key. Ingest answers 429 or 503 with `Retry-After` so exporters back off.
4. **The tenant comes from the API key or session only**, never from the payload or a client parameter.
5. **Redaction twice, on by default.** Secrets are dropped, not masked.
6. **No invented prices.** A model without a known price is reported as unknown cost.

## Ingest and the pipeline

Ingest authenticates the key, decodes OTLP (protobuf or JSON, optionally gzip), normalizes each span into a step, redacts, computes cost and applies the tenant's SDK settings.

The optional hosted LLM gateway accepts an authenticated Bindle key plus the
customer's provider credential, forwards OpenAI or Anthropic requests without
storing the provider credential, parses response token usage and emits a
payload-free canonical `llm_call` step. The local/self-hosted deployment writes
that step through the same normalized sink contract. A separately deployed
gateway can send the normalized step to ingest's authenticated
`/v1/internal/steps` endpoint; AWS-hosted gateway deployment remains
intentionally deferred.

- **Locally** (`BINDLE_SINK=opensearch`) it batches and writes OpenSearch itself.
- **On AWS** (`BINDLE_SINK=stream`) it puts each request's steps on a **Kinesis** stream as one gzipped `bindle.data.v1` record, keyed by the authenticated tenant. The envelope carries the source, trace IDs, event and idempotency IDs, event/receive times, redaction state and at-least-once delivery semantics. Anything over a record's 1 MB limit goes to S3 under `spool/`, and the record carries a validated pointer. If Kinesis throttles, ingest answers 503 so exporters retry.
- **`bindle-processor`** reads the stream and writes OpenSearch. Instances share shards through leases in the control-plane database; after resharding, parent shards are read before their children. Each batch is written before its checkpoint is saved (at-least-once), which is safe because writes are idempotent.

**Data-plane contract:** the envelope is assigned only after authentication and server-side normalization/redaction. A client cannot select the tenant, and a retry of the same normalized batch reuses its idempotency key. New readers accept the current contract and legacy `v=1` records so retained Kinesis data remains replayable during upgrades. `dataplane.Replay` replays newline-delimited redacted captures into processor or connector test callbacks. The contract fixtures live in `backend/internal/dataplane/testdata/`.

**Large payloads:** an input, output or reasoning field over 32 KB goes to S3 (a local directory in the docker stack) under `tenants/<tenant>/…`, after redaction. The index keeps a 4 KB preview and a reference; the console loads the full text, up to 1 MB per field. A byte budget on ingest's buffer turns floods of large payloads into 503 backpressure rather than memory exhaustion.

## Storage

OpenSearch holds the traces:
- **Steps** go to daily indices (`bindle-steps-YYYY.MM.DD`), deleted after 30 days. Re-sent batches are ignored, so exporter retries never duplicate data. Prompts, outputs and reasoning are full-text indexed.
- **`bindle-traces`** holds one summary per run, recomputed from the steps after each batch.
- **Tenant isolation:** every query goes through one function that adds the tenant filter and routing, so no query can skip it.
- **Least-privilege users:** `bindle_writer` can only add data and `bindle_reader` can only read.

## Accounts and ingest keys

The control plane lives in PostgreSQL, with row-level security per tenant:
- **Tenants, users and memberships.** A user's first sign-in creates their workspace, with them as owner.
- **Ingest keys** look like `bd_live_…` and carry 256 random bits. Only a SHA-256 hash is stored, and the key is shown once. Rotating issues a replacement while the old key keeps working for a grace period (24 hours by default). Revoking takes effect within a minute, the length of ingest's key cache.
- **Least privilege.** Each service has its own database role. Ingest can only resolve a key hash through a database function; the API can't delete anything and sees only its own tenant.

**Console sign-in** uses Amazon Cognito. Without Cognito configured (local development), the API's dev bypass serves the local tenant, and `deploy/local/.env`'s `BINDLE_API_KEY` is seeded as that tenant's key. The bypass is refused on a non-loopback listener.

## Remote SDK settings

Owners and admins can change, from **Settings → SDK settings**, without a redeploy: the sample rate, whether prompts and outputs are captured, and extra redaction patterns. The SDK polls `GET /v1/config` with its ingest key; agents pick changes up within two minutes. These settings are a ceiling: code can only be stricter. Ingest enforces them on every batch too, including from apps the SDK doesn't control. Extra patterns must compile as RE2 without nested repetition, and the built-in redaction can't be turned off.

## Agent limits and budgets

**Settings → Agent limits** stores a list of limits with the SDK settings (same version, separate API: `PUT /api/limits`). Each limit names an agent, or `*` for every agent without its own row, and sets any of: paused, max steps per run, max tokens per run, daily budget in USD, pause when over budget.

- **Enforcement is in the agent, at a call the agent makes.** The SDKs count steps (spans started in the trace), LLM tokens and repeated tool calls (same tool and arguments) per run in-process, read runs stopped from the console from their polled settings (`stopped_runs`, the last hour's stops), and `bindle.check_limits()` / `checkLimits()` raises when a limit applies. Nothing else in the SDK raises, so an agent is never stopped halfway through something it didn't expect.
- **Budgets are evaluated by `bindle-alerts`** every minute from priced spend since 00:00 UTC. The first time an agent goes over on a day, the worker records it in `control.budget_state` (insert-once) and notifies the workspace's alert channels. Ingest serves the day's over-budget agents with the config (`over_budget`), and the config's ETag changes with that list so polling SDKs see it.
- Unpriced models don't count toward a budget.

## Model prices

Costs are computed at ingest, when a step arrives, from `backend/pricing.json` (published list prices with source, publication date and optional effective interval) or from the workspace's own prices (**Settings → Model prices**, `PUT /api/prices`). Workspace prices win and are marked on the step (`bindle.price_source=workspace`). They match models like the list does (exact provider/model, then model, then model plus a date or version suffix), never reach the SDK, and apply only to steps that arrive after they're saved. Effective-dated list prices use the step's event time, so historical costs remain stable. Without a cached-input price, calls that used cached tokens stay unpriced.

## Sessions, feedback and search

- A **session** is the runs sharing a session ID (`bindle.set_session()` / `withSession()` tags every span started inside it, framework spans included). Sessions are aggregated from the run rollups on request.
- **Feedback** (`bindle.feedback()`) is an eval step with `score_source=user`, usually sent later with the run's trace ID (`bindle.current_trace_id()`); it rolls up to the run's session.
- **Outcomes** (`bindle.outcome()`) are eval steps with `score_source=outcome`. `GET /api/economics` joins them to the run rollups by trace: per agent version, priced cost divided by runs with a passing outcome, and wasted spend (failed runs and failed outcomes). Agents that send no outcomes use "no step failed and no negative feedback" instead; the response says which definition each agent used. Runs with unpriced model calls are counted, never estimated.
- **Problem runs to datasets**: `POST /api/datasets/{id}/items/from-problems` copies up to 50 recent runs from a failure group (step name and error pattern), negative feedback, failed scores or failed runs into a dataset, labelling each item with its source. `GET /api/problems/suggestions` proposes checks that would catch them (no step fails, the error text doesn't reach the user, the tool good runs always call, a step budget, valid JSON), graded against the problem runs and compared with the agent's recent good runs; nothing is saved until the user confirms.
- **Review queue** samples failed runs, negative feedback and failed scores into append-only review cases. Each decision has an audit row, the queue reports reviewer agreement when a case has multiple decisions, and accepted cases can be copied into a curated dataset. Dataset revisions advance when items are added or removed; experiments record the revision they evaluated.
- **Search** is OpenSearch full-text over step input, output, errors and names (simple query syntax), one hit per run, with highlighted snippets. Redacted values stay redacted; offloaded fields are searched in their preview.

## Evals and replay

- **Checks** (`internal/evals`) are deterministic: they read a run's final output (root step, else last LLM call), the tools it called, its steps, cost and duration. Results that can't apply (no output captured, unpriced model) are skipped, not failed.
- **Datasets** live in the control plane with copies of each run (input and output up to 64 KB each, 500 runs per dataset), so they outlive trace retention. Running checks on a dataset stores the tallies and failures.
- **Per-version results** grade up to 100 recent runs of each of an agent's 5 latest versions when the Agents page asks; nothing is precomputed.
- **Scores** from `bindle.score()` are eval steps. A score sent later carries the run's trace ID and `bindle.score.external`; its agent fields are cleared at ingest so the sender (a CI job) never relabels the run.
- **`bindle eval`** (Python SDK) runs the agent on an exported dataset in CI with the same checks (shared test vectors keep the Go and Python checks identical), compares with the dataset's original answers, and exits non-zero on a drop.
- **Release policies** are immutable, tenant-scoped versions of the `bindle.proof-policy/v1` contract. Owners and admins can register an owner and expiry, evaluate stored Proof Packs through the API, and record append-only, scoped exceptions with an approver and expiry. `GET /api/release-policies/{id}/profile` returns the exact profile shape consumed by `bindle-proof gate --policy`; expired policies are rejected by both paths, and exceptions are never applied implicitly.
- **OpenTelemetry evaluation events** (`gen_ai.evaluation.result`) are read from span events on `/v1/traces` and from log records on `/v1/logs` (other log records are dropped) and stored as scores of the evaluated run.
- **Replay** (`internal/replay`) calls the provider from bindle-api with the key the user pasted, for that request only: it isn't stored, logged, or echoed in errors, and providers are reached at fixed hosts. Replays are rate-limited (10 a minute per workspace) and not saved. Anthropic calls go through Anthropic's official Go SDK with environment defaults off, so nothing in the server's environment can change the key or host; OpenAI calls use the standard library.

## Price sources

- `bindle-prices check` fetches every source page in `pricing.json`, compares the page's prices with the baseline in `pricing-sources.json`, and checks each entry's prices are still on its page (matched to the model's row where the page has structured data). A weekly workflow opens an issue on a change. Prices are only ever edited by a person.
- Bedrock list prices come from AWS's public price list files (no credentials), cached for 6 hours, and are offered for copying into workspace prices: which tier applies depends on how a model is called, so Bindle doesn't pick one.

## Alerts

Rule kinds: runaway loop, failure rate, expensive run, unhappy users (share of negative feedback), cost regression (an agent's newest version vs the previous one, per run), new error (a pattern not seen in the 7 days before), and a weekly digest (Mondays 09:00 UTC).

`bindle-alerts` checks every workspace's rules once a minute. New workspaces start with a runaway-loop rule (the same tool called 5+ times with the same input in one run) and a failure-rate rule (20%+ of runs over an hour, at least 20 runs). An expensive-run rule can be added on the **Alerts** page.

Alerts go to Slack incoming webhooks, HTTPS webhooks or email (Amazon SES) and carry counts, tool names and a console link, never prompt or output content. Each alert fires once: its fingerprint is unique in the control plane.
- **Webhooks are signed:** `X-Bindle-Signature` is `sha256=` plus the HMAC-SHA256 of `X-Bindle-Timestamp + "." + body`, with a per-channel secret shown once.
- **No requests to internal addresses:** customer URLs are checked when saved and again at connect time (private, loopback, link-local, carrier-grade NAT and metadata addresses are refused) and redirects aren't followed.
- **Least privilege:** the alerts role can read rules and channels, add events and record delivery, nothing else.

## Feature flags and management keys

- **Feature flags** (`control.tenant_features`) gate the governance features per workspace: `ledger`, `passports`, `outcome_grading`, `learning_loop`. Only the operator changes them, with `bindle-admin features enable|disable|list` (schema-owner connection); no application role can write the table. Services read flags through a 30-second cache. With a flag off, the feature's API routes answer 404, its console pages are hidden and its pipeline work is skipped.
- **Management keys** (`bd_mgmt_…`) are for CLIs and CI, with scopes (`passport:write`, `vault:sync`, `skills:write`). Owners create them in Settings → Keys; they are stored hashed, like ingest keys. They go to ingest (the public edge) because the API is private. Ingest keys can't use management endpoints, so an agent can't rewrite its own passport.

## Ledger

- One SHA-256 hash chain per tenant and agent: each entry's hash covers the previous hash and a versioned canonical encoding of the entry. Entries are built from already-redacted step fields only (the normalized error pattern, never raw messages or content).
- PostgreSQL, partitioned by the UTC day an entry is appended. Triggers refuse `UPDATE`, `DELETE` and `TRUNCATE` for every role; writers append only through locked-down functions that serialize on the chain head, so retried batches don't double-write and concurrent writers can't fork the chain.
- Written by a sink that wraps the OpenSearch writer (ingest locally, the processor on AWS), after the batch is stored; a ledger failure fails the batch, which is then retried.
- Retention (`BINDLE_LEDGER_RETENTION_DAYS`, default 400) records each finished day's final hash before dropping whole days, so verification still works from the retained boundary.

## Passports and drift

- Passports (`bindle.passport/v1`, JSON) are versioned append-only per agent. Data classes are the redaction labels found in a step (labels only, never values).
- Drift is observe-only. Ingest checks tools, data classes, blocked egress and release actions per step; the alerts worker checks per-tool rates and budgets (unknown prices never count). Drift is stored on the step, written to the ledger and can fire `passport_drift` alerts.
- The Dogwood export uses only verified AgentCore Policy syntax: a `permit` per allowed tool, a `count … formerly within` temporal `forbid` per rate limit (AWS notes the caller can reset counts by starting a new session, so it shapes behaviour rather than enforcing security), and a `forbid` on release tools. Budgets stay with Bindle; data-class rules are emitted as a marked placeholder.

## Outcome grading

- `bindle.correlate(key, value)` sends a digest of the value; ingest stores `key:` plus a tenant-bound SHA-256, so raw identifiers never reach storage and tenants can never match each other's runs.
- Late events (`POST /v1/outcome-events` with an ingest key, or a signed webhook: HMAC-SHA256 over `t.body`, five-minute window, idempotent by content) are stored, and the alerts worker matches them to runs from the last 30 days, retrying with backoff for a configurable window (default 24 hours, at most 7 days) before marking them unmatched. Nothing is dropped silently.
- Reversal outcomes are applied when grading is queried, so changing the list re-grades past runs.

## Learning loop

- **Lessons:** failed steps with the same agent, step, tool and error pattern in at least N runs over 7 days (N is a workspace setting, default 5), recomputed hourly by the alerts worker with their evidence runs.
- **Drafting** runs in the customer's environment: the CLI downloads a lesson pack of already-redacted data with a management key and calls the customer's own function, as `bindle eval --judge` does. Bindle never holds model keys.
- **Checks** on every push and edit: Agent Skills frontmatter validation, redaction, the security detectors (a flagged skill needs a security reviewer) and the passport check.
- **Vault:** versioned notes (append-only history) with `[[links]]` and backlinks; every change is written to the ledger. Status moves draft → proven → approved → live (or retired); proving needs a passing replay report for that exact text, and only the agent's passport owner can approve.
- **Proving** (`bindle skills prove`) replays a lesson's failing runs in the customer's environment with recorded tool answers and runs the agent's eval dataset; it passes when it fixes at least X% of the failures (default 80) with no eval regressions.
- **Shipping:** only to agents that opted in. The SDKs fetch skills in the background (two-second limit, disk cache, silent on failure) and record a `bindle.skill.used` event when a skill is loaded. Hourly measurement compares runs with and without each release; a clearly worse result (at least 20 runs each side, and a success drop of 10 points or more, or the lesson's failure recurring 5 points more often) rolls back to the previous release. Kill switches reach the SDK through its polled config.

## Secrets

Secrets stored in the control plane (alert channel targets such as Slack webhook URLs, webhook signing secrets, outcome-endpoint signing secrets) are encrypted: with AWS KMS on AWS (a customer-managed key with rotation, each ciphertext bound to its tenant, purpose and row through the encryption context), and with AES-256-GCM using `BINDLE_SECRETS_KEY` in the local stack. With no key configured, creating a secret-bearing resource fails rather than storing plaintext. The API can only encrypt; the alerts worker and ingest decrypt, each for its own purposes, and channel test deliveries run in the alerts worker. `bindle-admin secrets encrypt` encrypts rows from before encryption.

## Framework support

Spans are normalized from OpenInference, the OpenTelemetry GenAI conventions and Bindle's own attributes. Checked end to end with stub models (see `examples/frameworks/`): LangChain/LangGraph, Strands Agents, Google ADK and Microsoft Agent Framework. IBM Bob-built agents are supported through standard OTLP runtime spans and have a versioned normalizer contract fixture. Microsoft Foundry Agent Service is supported from its source but not yet run against a real Foundry project.
