# Open items

Work that is known but not yet done. Larger efforts have their own plans in this folder.

- **Run on AWS.** The CDK stack synthesizes and the Docker stack is verified end to end; a first deployment to a real account is still pending.
- **CloudWatch span connector against real data.** [`deploy/connectors/cloudwatch-spans/`](../../deploy/connectors/cloudwatch-spans/) is tested with fixtures, not yet with real `aws/spans` data.
- **Google Gemini prices.** The effective-dated price entries and historical lookup are implemented. Remaining work is refreshing future Google pricing data and validating against the Google Cloud Billing Catalog API when credentials are available.
- **Normalizer contract tests per framework release.** The shared contract harness and versioned framework fixtures are implemented. Remaining work is expanding the fixture matrix as supported framework releases change.
- **Data-plane retention enforcement.** Local file/S3 payload deletion and search retention maintenance are implemented. Deployment-specific expiry and deletion evidence still need to be wired into each storage plane.
- **Forwarding cloud evaluation results.** OpenTelemetry `gen_ai.evaluation.result` ingestion is implemented for Azure AI Foundry and AgentCore-shaped records. Real Application Insights/CloudWatch validation still needs cloud accounts and redacted captures.
- **Hosted LLM gateway** ([plan](llm-gateway.md)). The local/self-hosted forwarding, usage parsing, canonical pricing, step emission, Compose wiring, durable PostgreSQL hourly spend cap, private ingest emission and serial/parallel benchmarks are implemented; provider-term confirmation and broader sustained soak validation remain. AWS deployment is intentionally last.
- **SOC 2** ([plan](soc2.md)). API-key lifecycle audit logging is implemented; broader audit coverage, deletion evidence, operational controls, policies and independent audit remain.

The gateway request-boundary core now includes provider-specific usage parsing,
canonical pricing, normalized LLM-step emission, an opt-in local Compose
service, durable hourly spend accounting, Bearer-auth credential isolation,
tenant-bound spend transactions, and serial/parallel forwarding benchmarks.
Private ingest emission and the local soak benchmark are now implemented.
Remaining gateway work is provider-term confirmation and broader sustained
load/soak testing. AWS deployment remains last. The append-only control-plane audit log
is wired to API-key lifecycle mutations; remaining SOC 2 work includes
auditing other mutations, deletion evidence, and operational policies.
