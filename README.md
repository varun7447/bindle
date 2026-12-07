<img src="docs/images/logo.svg" alt="Bindle" height="40">

# Bindle

Observability for AI agents: every step an agent takes (LLM calls, tool calls, retrievals, decisions, handoffs) in one trace, with failures, loops, latency and cost explained in plain language.

```python
import bindle
bindle.init(agent="support-triage")   # reads BINDLE_API_KEY; a no-op without it
```

## The console

Core places to investigate (**Home**, **Runs**, **Agents**, **Evals**, **Review**, **Alerts**) and one to configure (**Settings**: connect an agent, ingest keys, SDK settings, agent limits, model prices and data-plane profiles). `⌘K` opens the command palette for any page, including Agents, Evals, Sessions and Search, or accepts a pasted trace ID or agent name. Light and dark themes follow your OS, with a toggle in the sidebar.

Operational lists in **Runs**, **Sessions**, **Alerts** and the **Evals** workspace use compact, sortable data grids with sticky headers, collection counts, row-density controls and consistent pagination. Their interaction patterns are intentionally consistent across the console: one primary action per surface, quieter secondary actions, explicit destructive actions and modal create flows for empty collections. The Evals workspace uses HeroUI v3 primitives for accessible controls and dialogs while TanStack continues to provide dense table behavior. Runs retain virtualized rendering for larger loaded pages; sorting applies to the currently loaded page, while existing server-side pagination continues to load older records.

**Home** answers "is anything wrong?" in one line, then lists what needs attention, most severe first: steps that keep failing (grouped, with each distinct error), agents with a high failure rate, runaway loops, runs with far more steps or cost than that agent's typical run, agents spending a large share of their budget on runs that didn't succeed, and model calls with no known price. Each item links to the exact run or step to open. Key numbers are compared with the previous period, and every metric has a plain-language definition behind its `?`.

![Bindle console: Home (light theme)](docs/images/console-home.png)

**Run details** opens with a summary of what the run did: how many LLM and tool calls, what failed and why, whether a retry worked, possible loops, where the time went, and what it cost. Every line links to its step; the waterfall and the selected step's inputs and outputs are below, with the root-cause step selected by default. Linked runs, context/cache and memory/retrieval are compact evidence cards, so the diagnosis stays visible beside the supporting detail. When the failure traces back to an earlier step, the summary names it ("Likely cause: step 3 — lookup_order returned nothing, and step 4 answered without it") and selects it: a tool result that came back empty or failed and a later LLM call carried on without it, a tool the model called with arguments it rejected, the same call failing the same way on every retry, an answer cut off at the model's output token limit, or a prompt that grew too large (often after one huge tool result).

Run details also show compact **agent contract evidence**: passport drift when checks were attached, security and redaction signals, retries, cost completeness and linked proof. The page can copy a payload-free incident handoff or open the run as a dataset for evaluation. These are evidence actions, not model-generated verdicts.

**Turn health** checks the run for deterministic reliability signals: failed or retried steps, tool errors, runaway repetition, missing evidence and contract drift. It reports what needs review without turning an inferred signal into a model-generated verdict.

**Execution lifecycle evidence** records approvals, queued work, handoffs and outbox references alongside the trace. The lifecycle panel shows the observed state transitions and whether an approval or delivery is still pending, failed or complete.

**Trace graphs** connect related runs across queues, approvals, handoffs and linked services. The graph is paired with a text relationship list so the same evidence remains usable without relying on a visual diagram.

**Failure to release** is the console's quality loop: detect a problem, review the evidence, create a durable dataset, add an eval, compare the candidate version and apply the CI release gate. The same workflow rail appears on Home, run details, Evals, dataset details and Agents, so the next action stays visible as the investigation moves.

The **Evidence map** (`/evidence-map`) turns that loop into a provenance view: failure incidents and representative runs connect to human review, a dataset revision, eval results, version comparisons, the explicit release decision and the resulting Proof Pack state. Its summary shows completeness, contract and outcome evidence, the evidence hash and missing items in one place; each missing item links to the corrective console surface. Agent, version, revision and experiment filters are URL-addressable for shareable investigations. It is built from stored records, includes a text relationship list for accessible review, and never replaces the CI gate.

Alert groups can create a dataset in one action. The dataset retains its source incident, inclusion label and representative traces; dataset lifecycle states are collecting, ready for evaluation, baseline and archived. Curated item changes advance a dataset revision, and experiments record the exact revision they compared.

**Experiment room** compares a baseline and candidate version on the same dataset with explicit pass-rate, cost and latency tolerances. It includes deterministic checks plus imported customer scores, business outcomes and contract drift when those signals exist. It records an approved, blocked or inconclusive decision, preserves the metric snapshots, supports an append-only explicit release approval tied to the evidence hash, and exports a JSON evidence record. The CI gate remains authoritative.

**Proof Pack** exports that release evidence as a payload-free `bindle.proof/v1` record. It includes the exact dataset revision, source trace IDs, eval results, comparison metrics, reviews, outcome evidence and approval state, then computes a canonical SHA-256 hash. Missing contract, outcome or approval evidence produces an `inconclusive` proof state; `proof.Verify` and the `bindle-proof verify` command can validate a downloaded pack offline. `bindle-proof gate` lets CI require complete, explicitly approved evidence. The API can persist a verified pack as an append-only control-plane record.

**Release attestations** bind an approved, complete Proof Pack to an Ed25519
signature without sending a private key to Bindle. CI can generate a local key,
sign the verified pack and run an offline `bindle-proof gate-attestation`;
verification checks the proof ID, evidence hash, signer, decision and
signature. An authenticated CI job can attach that exact artifact to an
experiment; the console verifies the stored signature before displaying it.

**Episode Packs** are the incident companion to a Proof Pack. They contain
source trace IDs, a dataset revision reference, trajectory counts, failure
attribution, permission evidence and the verification report, but no prompts,
outputs or tool payloads. Download one from an experiment or generate it with
`bindle-proof episode` for a reproducible, reviewable failure artifact.
`bindle-proof replay-diff` compares two payload-free trajectory summaries and
can bind the resulting divergence report into the Episode Pack.

**Process-safety release policies** extend the CI gate beyond pass rate.
`bindle-proof gate` can require no passport drift, a passing customer-run
safety evaluation and a passing recoverability evaluation. Missing evidence is
reported as a gate failure; it is never treated as safe.

Teams can keep those requirements in a reviewed, versioned policy profile and
reuse it locally and in CI:

```json
{
  "schema": "bindle.proof-policy/v1",
  "name": "production",
  "rules": {
    "require_evaluations": true,
    "require_contract": true,
    "require_no_drift": true,
    "require_process_safety": true,
    "require_recoverability": true,
    "require_approval": true
  }
}
```

Run it with `bindle-proof gate --policy release-policy.json proof.json`.
Existing `--require-*` flags remain available and can tighten a profile for a
single invocation. Unknown fields and unsupported policy schemas fail closed.
Owners and admins can also register immutable, versioned policy profiles in
Evals → Policies, attach explicit expiring exceptions to a policy version, and
evaluate a stored Proof Pack through the private API. An exception is never
silently applied: the caller must select it, and the evaluation records whether
the result passed, was blocked, or passed with an exception.
CI can fetch the exact policy profile shape from the registry and pass it
directly to `bindle-proof gate --policy`.

Proof Packs also include reconciliation status: failed customer evaluators and configured reversal outcomes become explicit contradictions, while observed contract drift remains visible as pending contract evidence rather than being hidden behind a successful final answer. The pack retains the latest matched outcome timestamp and reversal names without copying business payloads.

**Review queue** collects recent failed, disliked or failed-score runs for human adjudication, with source filters and queue health. A reviewer can accept a real problem, reject a false positive or mark it uncertain, add a label and comment, record the business outcome and promote the reviewed run into a curated dataset. Decisions are append-only with history and agreement tracking; original trace evidence is never overwritten.

**Evidence query** is a read-only natural-language shortcut over Search. It explains the filters it derived, links every result to a trace and can add selected evidence to a dataset; it does not call a model or make unsupported claims.

**Customer-run evaluator contract** lets evaluators run in the customer’s environment and return only a signed, payload-free result bound to a trace or dataset item. Each result names an evaluation dimension such as correctness, safety, recoverability, cost or business outcome. Bindle does not receive the evaluator’s model key or private judging logic; tenant identity comes from the authenticated request. The authenticated API accepts these envelopes at `POST /api/evaluator-results`, rejects invalid signatures or dataset references, stores them append-only, and includes their provenance in the Evidence map and Proof Packs.

Evaluator results can be compared across independent evaluator versions with
dataset calibration evidence: agreement, overlapping subjects and score
distance are shown as diagnostics, not as a verdict about which evaluator is
right. The dataset API exposes this at
`GET /api/datasets/{id}/evaluator-calibration`.

The `bindle-evaluator` helper generates evaluator keys, signs results locally and submits signed envelopes from customer-controlled CI. The private evaluator key remains in the customer's secret store.

**Compare runs** (`Compare with…` on any run) lines up two runs' steps and says where their paths first diverge ("The runs match for the first 4 steps, then diverge: A calls refund, B calls escalate"), which steps only one run took, how often each tool was called in each, and what changed in the steps both took: status, duration, tokens, cost, model and tool arguments.

![Bindle console: Run details (dark theme)](docs/images/console-trace.png)

**Context and cache** (on runs with several LLM calls) shows each call's prompt size and how much came from the prompt cache, the largest tool results, and plain hints: the prompt grew 25×, only 5% was cached, a 64 KB tool result is carried in every later prompt.

**Memory and retrieval** summarizes retrieval steps in the same run: retrieval count, returned bytes, latency, failures, redactions and the largest result, with each row linked back to its step. It is deterministic and uses the redacted step metadata already stored by Bindle.

**Agents** compares an agent's versions (failure rate, cost per run, p95, steps, cache share, tool errors, each against the previous version), shows how the newest version's path changed ("v2 calls search 3.0× as often per run (2.4 vs 0.8)", tools it started or stopped calling) with a link to compare a recent run of each version, and lists tool health: failures, bad-argument errors (the model misread the schema), latency and result size, for SDK tools, MCP tools and AgentCore Gateway tools alike.

**What users ask about** (on the Agents page) lists topics that are new or appear in a clearly larger share of an agent's runs than in the period before, with example runs, plus how many runs had a user message and whether messages got longer. It reads the end user's message of each run (the last user message sent to the model, or the agent's input), counts each run once, and uses word statistics in OpenSearch, not a model. The weekly digest includes the rising and new topics.

**Security signals** flag steps worth a second look: possible prompt injection (a tool result or retrieved document that tells the model to ignore its instructions, reveal its system prompt, hide something from the user or take on an unrestricted role, or that carries chat control tokens or invisible text), a credential that surfaced in a result (Bindle redacts it before storage and keeps only a count), and possible data exfiltration (a tool call with a very long URL query string or encoded blob, or sensitive data passed to a tool that sends messages or requests). They show on Home, in the run summary and as a badge on the step, each with a plain explanation; a **Security signal** alert rule notifies your channels. Detectors are deliberately conservative and are signals to review, not verdicts.

**Alerts** can be reviewed by the last 24 hours, 7 days or 30 days. Alert history groups repeated firings with the same rule and summary, shows the occurrence count and latest representative run, and provides 10 groups per page with numbered navigation. Rules include proof completeness and proof contradiction thresholds, using only payload-free Proof Pack metadata. Proof alerts link directly to the Evidence Map for corrective action. Each group has durable review state—acknowledge, start review, mark fixed, mute, close or reopen—with the current assignee retained. Rules and channels stay separate so configuration is easy to scan.

**Sessions** group a conversation's runs (one session ID) into a chat view with how it ended and what the user said (`bindle.feedback()` thumbs and ratings); Home flags conversations where users were unhappy. **Search** finds runs by what was said, what a tool returned, or the error.

**Linked runs** connect work that doesn't fit in one trace: a run that waits in a queue or for a human's approval, hands over to another agent, or calls tools on an MCP server. Store `bindle.context_token()` with the work and call `bindle.resume(token)` where it continues (hours later or in another service); the run page then lists what it continued from, continued in, or handed off to, and the summary says so. MCP calls carry the trace in `params._meta` (`bindle.inject_mcp_meta()` and `bindle.mcp_server_context()`), and HTTP calls between agents use the standard `traceparent` header ([`docs/integrations/multi-agent.md`](docs/integrations/multi-agent.md)).

**Evals** grade runs without calling a model: checks such as "output contains", "matches a pattern", "valid JSON", "tool was (not) called", "at most N steps", "costs at most" or "no step failed". They run on **datasets** saved from runs (copies that outlive trace retention) and on a sample of each version's recent runs, shown per version on the Agents page. Model-graded scores run in your own environment: export a dataset as JSON Lines, grade it with your judge, and send results with `bindle.score(name, value, trace_id=…)`. Bindle never holds your model keys. `bindle eval` runs an agent on a dataset in CI and fails the pull request when the pass rate drops (`examples/ci/`). Scores from any OpenTelemetry evaluator arrive as the standard `gen_ai.evaluation.result` event ([`docs/integrations/evaluations.md`](docs/integrations/evaluations.md): Azure AI Foundry, Vertex AI, AgentCore).

**IBM Bob** agents are supported through their runtime's OpenTelemetry
exporter. Bindle recognizes IBM Bob source scopes, maps standard `gen_ai.*`
and tool spans to agent steps, and keeps the same redaction, cost, replay,
dataset and evaluation workflow. This observes the Bob-built runtime, not
editor keystrokes or workspace contents; see
[`docs/integrations/ibm-bob.md`](docs/integrations/ibm-bob.md).

**Production problems become eval cases** in one step: from a failure group on Home, conversations users disliked (Sessions), failed scores, or an agent's failed runs, **Add these runs to a dataset** copies up to 50 recent matching runs into a new or existing dataset, each labelled with where it came from. Bindle proposes checks that would have caught them (no step fails, the error text doesn't reach the user, the tool good runs always call is called, a step budget against runaway loops, valid JSON when good runs return JSON), shows how many of the runs each one fails, and saves only the ones you keep.

**Outcome economics** answers "what does one good result cost?". Send `bindle.outcome("ticket_resolved")` (or `success=False`) when a run does, or doesn't, do its job; the Agents page then shows each version's cost per successful outcome and its wasted spend (failed runs and failed outcomes). Agents that send no outcomes count a run as successful when no step failed and no user gave it a thumbs down, and the page says which definition it used. Unpriced model calls are never estimated: amounts that include them are shown as lower bounds.

The ingest and AWS processor share a versioned, redacted `bindle.data.v1` event contract. It derives the tenant only after authentication, records the source and event times, and gives each normalized batch a stable idempotency key so at-least-once retries do not create a second logical event. Legacy stream records remain readable during upgrades.

Bindle also defines an internal deployment-profile contract for local, single-account AWS, dedicated AWS and self-hosted data planes. Registration, assignment and health records keep tenant identity in authenticated transport, expose operational failure classes such as queue or storage failure, and carry no trace payloads. Owners can register and choose the active ingest destination in Settings, while a runtime can publish health through the private API with a narrowly scoped `data-plane:health` management key. Owners also record a retention period per data-plane profile; deployment operators apply that policy to the local search/stream retention configuration. Existing traces remain in the data plane that accepted them; live AWS registration and automated deletion remain separate operations.

**Replay** re-runs one captured LLM call with an edited prompt or another model, using a provider key you paste for that request only (never stored), and shows the answer, tokens, cost and latency next to the original.

**Model and provider arena** runs an ephemeral replay matrix with customer-supplied provider keys, then compares completion, latency and known cost. It reports strict, unambiguous operational leaders only; answer quality remains unknown until a customer evaluator supplies that evidence.

**Agent limits** pause an agent, cap steps or tokens per run, stop a run that calls the same tool with the same arguments more than N times (a loop guard), or set a daily budget. **Stop run** on a run's page stops that one run. They take effect where the agent calls `bindle.check_limits()` (Python) or `checkLimits()` (TypeScript), which raises an error the agent can handle; Bindle never stops an agent anywhere else. The SDK refreshes its settings about once a minute, so a stop or a new limit arrives within about a minute. Budgets use priced spend since 00:00 UTC and notify your alert channels once a day.

**Replay with recorded tools**: **Download for replay** on a run's page saves its input and every tool call (arguments, result, or the error) as a cassette file. `bindle.Cassette` (Python) or `Cassette` (TypeScript) re-runs your agent on that input with each tool answered from the recording, so a prompt, model or code change can be tried on a real failure without touching live systems, and `cassette.report()` shows where the new run took a different path ([`examples/sdk/replay_with_cassette.py`](examples/sdk/replay_with_cassette.py)).

**Reliability evidence**: data-plane captures can be replayed with a lossless
dead-letter stream, and the backend's storage-neutral SLO calculations keep
ingest acceptance, trace availability, proof generation, delayed evidence,
missing evidence and contradictions separate. See
[`docs/plans/reliability-slos.md`](docs/plans/reliability-slos.md) and the
AWS validation runbook before testing a real account.

**Governance features** are turned on per workspace by the operator (`bindle-admin features enable --tenant <id> <feature>`); each is off until then:

- **Ledger** (`ledger`): a tamper-evident record of what each agent saw, decided, called and cost. Every step becomes a redacted entry in a per-agent SHA-256 hash chain that the database refuses to edit or delete. The agent's **Ledger** tab opens with "Ledger intact for the last 30 days: 1,204 entries" (or the first broken entry), and each day has a plain-English summary to download as audit evidence.
- **Passports** (`passports`): a JSON manifest per agent declaring its owner, allowed tools, data classes it may handle or must never send out, budgets, per-tool rate limits and release rights. Push it from CI with a management key (`bindle passport push passport.json`). Bindle reports **drift** without blocking anything: a tool outside the passport, a disallowed data class, blocked data sent to an outbound tool, a rate or budget overrun, or a release action without release rights. Each drift shows on Home and on the step, goes to the ledger and can trigger a `passport_drift` alert. `bindle passport export --format dogwood` compiles a passport into AWS Dogwood (Cedar-compatible) policies for AgentCore Policy (experimental).
- **Outcome grading** (`outcome_grading`): "was the agent actually right?". An agent records a correlation key during a run (`bindle.correlate("ticket_id", "T-123")`, stored only as a hash), and your business system reports what happened later (`POST /v1/outcome-events`, or a signed webhook). Outcomes you mark as reversals (`ticket_reopened`, `refund_reversed`) count a run as wrong even when every step and eval passed. The Agents page shows the outcome-graded success rate per version and the runs that passed evals but were reversed, one click from an eval dataset.
- **Learning loop** (`learning_loop`): repeated failures become **lessons**; `bindle skills draft` turns a lesson into a skill in the open [Agent Skills](https://agentskills.io) format, using your own model in your own environment (Bindle never holds model keys). Every skill is scanned for injected instructions and secrets and checked against the agent's passport, versioned in a per-agent **vault** (with links, backlinks and `bindle vault pull`/`push` to review skills in pull requests), and must be **proven** by replaying the real failures with recorded tools (`bindle skills prove`) before its owner can approve it. Agents that opt in load approved skills through the SDKs or `bindle mcp`, fetched in the background so a Bindle outage never affects them; a skill that makes results worse is rolled back automatically, and kill switches stop one skill or all of an agent's.

**Step inputs and outputs** show as a conversation (system, user, assistant and tool messages, tool calls with their arguments) for every supported framework, with the raw text one click away. Sensitive values are redacted before storage. When content is missing, the console says why: content capture is off for the workspace, off in the agent's code, or the framework doesn't send it by default (with the exact setting to turn on).

![Bindle console: a step as a conversation](docs/images/console-conversation.png)

**Cost** comes from published list prices (`backend/pricing.json`: Anthropic, OpenAI and effective-dated Google Gemini entries, with each entry's source and date, including long-prompt tiers), or from **Model prices** in Settings, where a workspace enters what it actually pays (discounts, batch, Bedrock, Vertex, Azure or self-hosted models). For Bedrock it shows AWS's public list prices for a region (global and in-region tiers) to copy from. A weekly job (`bindle-prices check`) compares `pricing.json` with the providers' pricing pages and opens an issue when one changes. Cost is computed at the step's event time, so later price changes never rewrite history; the run detail shows the applied price basis when known. Models without a known price are shown as unknown, never estimated.

The optional **LLM gateway** provides an SDK-free integration for local and
self-hosted deployments. It authenticates the tenant with a Bindle key,
forwards OpenAI and Anthropic requests without storing provider credentials,
parses JSON and streaming token usage, computes canonical cost and emits a
normalized `llm_call` step. It is enabled separately from the normal local
stack with the Compose `gateway` profile. A separate private deployment can
send normalized steps to ingest through `BINDLE_GATEWAY_INGEST_URL`. When the
gateway uses the control-plane
database, `BINDLE_GATEWAY_MAX_SPEND_USD_HOUR` enables an optional durable
per-tenant/provider hourly threshold; new calls are blocked after recorded
spend reaches it, while in-flight calls can finish. Unknown-priced calls are
never estimated.

Design rationale, colors and accessibility checks: [`docs/design/console.md`](docs/design/console.md). Brand colors, type and logo rules: [`brand/BRAND.md`](brand/BRAND.md).

## Repository layout

| Path | What it is |
|---|---|
| [`backend/`](backend/) | Go services: `bindle-ingest`, optional `bindle-gateway`, `bindle-api`, `bindle-processor`, `bindle-alerts`, `bindle-migrate`, and the operator tool `bindle-admin` (feature flags, secret re-encryption) |
| [`console/`](console/) | Next.js console |
| [`brand/`](brand/) | Brand guide ([`BRAND.md`](brand/BRAND.md): colors, step-type palette, type, logo rules, voice), design tokens (`tokens.css`, `tokens.json`) and logo files |
| [`site/`](site/) | Product website: plain HTML, one stylesheet on the brand tokens, no build step ([preview and deploy](site/README.md)) |
| [`sdks/python/`](sdks/python/) | `bindle-sdk` for Python, plus the `bindle init` CLI and `bindle mcp` server |
| [`sdks/typescript/`](sdks/typescript/) | `@bindle-ai/sdk` for Node.js |
| [`deploy/local/`](deploy/local/) | Docker Compose stack for development |
| [`deploy/aws/`](deploy/aws/) | AWS CDK stack |
| [`deploy/connectors/cloudwatch-spans/`](deploy/connectors/cloudwatch-spans/) | Customer-deployed forwarder for AWS service spans (AgentCore Gateway, Policy, Identity) from CloudWatch to Bindle |
| [`deploy/otel-collector/`](deploy/otel-collector/) | Optional OpenTelemetry Collector config for regulated tenants |
| [`examples/`](examples/) | `sdk/`: quickstart, demo agent and linked runs (approval, handoff, MCP). `frameworks/`: LangGraph, Strands, Google ADK and Microsoft Agent Framework agents with stub models. IBM Bob-built runtimes use the standard OTLP setup in [`docs/integrations/ibm-bob.md`](docs/integrations/ibm-bob.md). `agentcore/`: a Strands agent for Amazon Bedrock AgentCore Runtime. `ci/`: a GitHub workflow that runs `bindle eval` on pull requests |
| [`docs/`](docs/) | [Architecture](docs/architecture.md), [console design](docs/design/console.md), [evaluation integrations](docs/integrations/evaluations.md) (Azure AI Foundry, Vertex AI, AgentCore), [multi-agent tracing](docs/integrations/multi-agent.md) (queues, approvals, handoffs, MCP), [plans and open items](docs/plans/) |
| [`.github/workflows/`](.github/workflows/) | CI: every test suite, container builds and `cdk synth` on each pull request; a weekly check of the model pricing pages; publishing `site/` to GitHub Pages on changes to `main` |

## Run it locally

Needs Docker, Go 1.25+, Node 20+ and Python 3.9+. Go dependencies are downloaded at build time (not committed); on networks that block `proxy.golang.org`, set `GOPROXY=direct` (the local Docker stack already does).

```bash
make up          # local stack: OpenSearch, PostgreSQL, ingest, API, alerts
make console     # console at http://localhost:3000 (signed in as the local dev workspace)
make demo        # send demo runs, including one with a runaway loop
```

To run the optional local LLM gateway, set at least one provider base URL in
`deploy/local/.env`, then start its profile:

```bash
docker compose -f deploy/local/compose.yaml --profile gateway up --build gateway
```

It listens on `127.0.0.1:8090`; route requests through `/openai/...` or
`/anthropic/...` and provide both the Bindle key and the provider's normal
credential header. Provider credentials are passed through and are not stored.
For a separate private deployment, set `BINDLE_GATEWAY_INGEST_URL` to the
ingest service's internal `/v1/internal/steps` endpoint; the gateway forwards
only normalized, payload-free steps using the request's Bindle credential.

Then point any agent at it:

```bash
set -a; . deploy/local/.env; set +a      # BINDLE_API_KEY and BINDLE_ENDPOINT
pip install -e sdks/python
python examples/sdk/quickstart.py
```

To try the governance features locally, turn them on for the dev workspace:

```bash
for f in ledger passports outcome_grading learning_loop; do
  docker compose -f deploy/local/compose.yaml run --rm --entrypoint /bindle-admin setup features enable --tenant dev-tenant $f
done
```

`make help` lists every target. Details: [`deploy/local/`](deploy/local/).

## Tests

```bash
make test        # Go (vet + tests), Python SDK, TypeScript SDK, console (typecheck, tests, build)
```

CI runs the same checks, plus the control-plane database tests, both container images and `cdk synth`, on every pull request.

Each part can also be run alone (`make test-backend`, `test-python`, `test-typescript`, `test-console`). Integration tests against the local stack are described in [`backend/`](backend/).

## Deploy

See [`deploy/aws/`](deploy/aws/): ingest, a private API, the console behind HTTPS with Cognito sign-in, and the data stores, all on ARM (Graviton) Fargate tasks. `cdk deploy` builds the images locally, so Docker must be running; pass `-c goproxy=direct` on networks that block `proxy.golang.org`. Deploying creates paid AWS resources.

## License

Bindle is licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE) for attributions of the backend's dependencies, such as the PostgreSQL driver (MIT) and the Anthropic Go SDK (Apache 2.0). Contributions are accepted under the same license; see [CONTRIBUTING.md](CONTRIBUTING.md).
