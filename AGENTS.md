# Bindle: handoff brief

You're working on **Bindle** (github.com/varun7447/bindle, public, Apache-2.0), an open-source observability platform for AI agents. The maintainer is `varun7447`. Read `README.md`, `docs/architecture.md` (especially "Design rules"), `CONTRIBUTING.md`, `docs/design/console.md` and `brand/BRAND.md` before changing anything.

## What Bindle does

Every step an agent takes (LLM calls, tool calls, retrievals, decisions, handoffs) lands in one trace. Bindle explains failures, loops, latency and cost in plain language. Problems it solves:

- "Why did this run fail?": run summaries and the likely-cause step.
- "Is anything wrong?": Home lists issues by severity.
- "What does it cost?": list prices, no guessing.
- "Did v2 get worse?": version comparison, evals, CI gating.
- "Can we prove what it did, and keep it in bounds?": ledger, passports, outcome grading, learning loop.

## Architecture

- **backend/ (Go 1.25+)**
  - `bindle-ingest`: OTLP/HTTP `/v1/traces` and `/v1/logs`. Normalizes spans to steps, redacts, prices, applies workspace settings. Also serves `/v1/config`, `/v1/outcome-events`, and passport, skills and vault endpoints for management keys.
  - `bindle-processor`: Kinesis → OpenSearch, used on AWS.
  - `bindle-api`: the console's private API.
  - `bindle-alerts`: alerts, budgets, the weekly digest, outcome matching, lessons, skill measurement and rollback, channel test deliveries.
  - `bindle-migrate`, `bindle-prices`.
  - `bindle-admin`: operator tool for feature flags and `secrets encrypt`.
- **Storage:** OpenSearch holds steps and traces in daily indices. PostgreSQL is the control plane: tenants, keys, settings, evals, alerts, ledger, passports, outcomes, vault, skills. Every table has row-level security, and roles have least privilege.
- **console/:** Next.js 16. Home, Runs, Agents, Evals, Alerts, Settings. Midnight and Indigo brand with Geist type.
- **sdks/python** (`bindle-sdk` and the `bindle` CLI: init, check, eval, mcp, passport, skills, vault) and **sdks/typescript** (`@bindle-ai/sdk`).
- **deploy/local:** Docker Compose. **deploy/aws:** CDK on ARM Fargate, with ALB, Cognito, OpenSearch, RDS, Kinesis and a KMS key.
- **site/:** static product website, published to GitHub Pages by `.github/workflows/pages.yml`.

## Governance features (on `main`, off by default per workspace)

Enable with `bindle-admin features enable --tenant <id> <ledger|passports|outcome_grading|learning_loop>`.

- **Ledger:** a per-agent SHA-256 hash chain of redacted step summaries. Append-only at the database level, with verify and a daily summary.
- **Passports:** a JSON manifest per agent (tools, data classes, budgets, limits, release rights) with observe-only drift detection. Pushed with management keys (`bd_mgmt_…`). Experimental Dogwood/Cedar export.
- **Outcome grading:** `correlate()` stores hashed keys; late or signed outcome events; reversals.
- **Learning loop:** lessons, skills in Agent Skills format drafted with the customer's own model, a security scan and passport check, a vault, proof by replay, opt-in shipping, auto-rollback and kill switches.
- **Secrets** in Postgres are encrypted: KMS on AWS, AES-GCM locally. The API can only encrypt.

## Rules you must follow

1. **Design rules:**
   - The tenant comes only from the authenticated key or session.
   - The SDK must never break or slow the agent (async, bounded, silent on failure).
   - Redaction is on by default and runs twice.
   - Never invent model prices: unknown means `cost_known=false`.
   - Explanations are deterministic, not model-generated.
2. **No stored model keys.** Replay takes a key per request; LLM judging and skill drafting run in the customer's environment.
3. **No third-party vendors:** AWS plus community open source only (OpenSearch, Postgres, Cognito, KMS). Go uses the standard library unless there's a stated reason.
4. **Keep identifiers and secrets out of the repo.** No Amazon or AWS account IDs except the doc examples `111122223333`/`123456789012`, no CodeArtifact URLs, no amazon.com emails, no keys. Never commit `.env`.
5. **Commits** as `varun7447 <116230285+varun7447@users.noreply.github.com>`. Small, focused commits on a feature branch. Commit or push only when asked. Open PRs into `main`.
6. **README** must describe every shipped feature; it has no "Status" section. Plans go in `docs/plans/`. Roadmap items stay out of public docs and the site until they ship.
7. **Ask first** before anything that costs money (deploys, new AWS resources) or is hard to reverse.
8. **Ports:** the local stack binds to 127.0.0.1 only. Never open a port to all interfaces.

## Build and test on this machine

- **Go:** `GOTOOLCHAIN=local GOPROXY=direct /opt/homebrew/bin/go` (`proxy.golang.org` is blocked; `/usr/local/go` is too old).
- **`make test`** needs `PATH=/opt/miniconda3/bin:/opt/homebrew/bin:/usr/local/bin:$PATH`, because that Python has pytest. Revert any `package-lock.json` changes it makes.
- **Database integration tests:** run them against a throwaway `postgres:17` on 127.0.0.1 (a non-default port such as 55440) with `BINDLE_POSTGRES_TEST_URL`, and remove the container afterwards.
- **Local stack:**
  1. `make up`, then `make console` (http://localhost:3000), then `make demo`.
  2. Run `set -a; . deploy/local/.env; set +a` for the SDK environment.
  3. The dev workspace is `dev-tenant`. Enable flags through `docker compose -f deploy/local/compose.yaml run --rm --entrypoint /bindle-admin setup …`.
  4. `BINDLE_API_DEV_AUTH_BYPASS_EMAIL` lets you act as a passport owner locally.
- **AWS CLI:** use `/opt/homebrew/bin/aws`.
- **Shell:** zsh, so use arrays for multi-word variables.

## Known open items

- Dogwood data-class rules are a placeholder, and the export hasn't been checked with the reference parser.
- KMS is tested only against a simulated server.
- The first real AWS deployment is pending. It needs an ACM cert for the ingest and console hosts in the deploy region, plus the `consoleUrl` and `ingestUrl` context values.
- The website doesn't describe the governance features yet.
- Gemini prices need effective-dated entries.
- The full list is in `docs/plans/open-items.md`.
