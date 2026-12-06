# Plan: hosted LLM gateway

Status: implementation slice complete for local/self-hosted deployment;
hosted AWS rollout remains pending provider terms, public endpoint design and
production load validation.

The repository now contains a provider-allowlisted HTTP forwarding core under
`backend/internal/gateway/`. It authenticates the Bindle key separately from
the provider credential, strips Bindle identity headers before forwarding,
supports OpenAI and Anthropic route prefixes, preserves streaming responses,
supports bounded per-tenant/provider request guards, and exposes a
payload-free recorder hook. It now parses OpenAI and Anthropic JSON/SSE usage,
including the OpenAI Responses usage shape and provider cache counters,
computes canonical cost from the shared price table, emits `llm_call` steps,
supports an optional durable PostgreSQL hourly spend cap, and has an opt-in
local Compose deployment plus serial and parallel forwarding benchmarks. Spend
reads and writes are now bound to the authenticated tenant in a
transaction-local database setting. A separate gateway can emit its
payload-free normalized steps to the ingest service's private internal-step
endpoint without storing or forwarding provider request bodies.

## Problem

Some teams can't add an SDK (no code access, many services, other languages), but they can change the base URL their LLM client calls. A gateway that sits between the agent and the model provider gets them traces, cost and loop detection with one config change. It can also do things tracing alone can't: stop a runaway loop or enforce a spend cap before the call is made.

## Scope (v1)

- An HTTPS service, `gateway.bindle.ai`, that accepts the OpenAI Chat Completions and Anthropic Messages request shapes and forwards them to the provider the customer chose. Bedrock follows in v2 (it needs SigV4 with the customer's credentials, which changes the trust model).
- Auth: the customer's Bindle ingest key in one header, their provider key in the provider's usual header. The tenant comes from the Bindle key only.
- If a client uses `Authorization: Bearer <bindle-key>` for Bindle
  authentication, that credential is consumed by the gateway and is not
  forwarded upstream. Provider `Authorization` is forwarded only when the
  Bindle key is supplied through `x-bindle-key`, keeping the two credentials
  unambiguous.
- **Provider keys are passed through, never stored.** No key vault in v1.
- Each call becomes an `llm_call` step on the same normalized pipeline, with
  tokens from the provider's response and cost from the same pricing table
  (unknown model → `cost_known=false`). The local gateway writes directly to
  the configured sink; a separate private deployment can emit the normalized
  step to ingest through `/v1/internal/steps`. AWS-hosted gateway wiring
  remains intentionally deferred.
- Streaming (SSE) passes through unchanged; the step is written when the stream ends.
- Anthropic cache-creation input is retained as a step attribute, but its cost
  is marked unknown until the shared pricing model represents that charge; the
  gateway never guesses.
- Optional request guards, off by default, enforce per-tenant/provider calls
  and request bytes per hour. An optional PostgreSQL-backed hourly USD cap
  records only known canonical costs and atomically accumulates them by tenant,
  provider and UTC hour. It blocks new calls after the recorded threshold is
  reached; in-flight calls can finish because exact cost is known only after a
  provider response. Database failures fail open; unknown prices are never
  estimated.

## Not in v1

Caching, retries/fallbacks across providers, prompt management, stored provider keys.

## Design notes

- Go stdlib HTTP forwarding, same deployment shape as ingest: Fargate behind
  an HTTPS-only ALB when the hosted service is launched.
- Fail open: if Bindle's pipeline is slow or down, the provider call still goes through and the step is dropped, never the request. Latency budget: under 10 ms added at p99, excluding the provider.
- Redaction applies before the step is written, exactly as for ingest. Bodies are never logged.
- Egress only to an allowlist of provider hostnames, so the gateway can't be used as an open proxy.

## Open questions

- Which providers' terms allow a third party to relay requests with the customer's key? Check each provider's terms before launch.
- Pricing for gateway traffic vs. trace ingest.

## Estimate

The local implementation covers OpenAI + Anthropic shapes, streaming, steps,
canonical pricing, request guards, durable spend accounting, Compose wiring,
private ingest emission, race testing and repeatable serial/parallel
benchmarks. The provider-terms engineering review is documented separately;
written provider confirmation is still required before any shared hosted
relay. Remaining engineering work is sustained load/soak testing. AWS
deployment remains the final phase.
