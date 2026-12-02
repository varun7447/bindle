# IBM Bob

Bindle supports agents authored in [IBM Bob](https://bob.ibm.com/) when the
agent runtime exports OpenTelemetry traces over OTLP/HTTP. The integration
uses the same redaction, normalization, pricing and tenant isolation as every
other OTLP source.

This integration observes the agent that Bob helped create or edit. It does
not ingest editor keystrokes, local workspace contents or Bob UI activity.
Only the runtime spans that the application exports are sent to Bindle.

## Configure the runtime

Create an ingest key in Bindle, then configure the runtime environment:

```bash
export BINDLE_API_KEY=<your ingest key>
export BINDLE_ENDPOINT=<your Bindle ingest URL>
export OTEL_EXPORTER_OTLP_TRACES_PROTOCOL=http/protobuf
export OTEL_EXPORTER_OTLP_ENDPOINT="$BINDLE_ENDPOINT"
export OTEL_EXPORTER_OTLP_HEADERS="authorization=Bearer $BINDLE_API_KEY"
export OTEL_SERVICE_NAME=ibm-bob-agent
```

Use the OpenTelemetry SDK or instrumentor supported by the runtime language.
Bindle recognizes IBM Bob source scopes such as `ibm.bob` and
`ibm.bob.telemetry`, and also accepts standard `gen_ai.*` and tool span
attributes. If the runtime does not identify its source scope, set
`bindle.framework=IBM Bob` on the resource or span.

Bindle maps the standard operations to agent, LLM and tool steps. Content is
redacted twice by default; set `BINDLE_CAPTURE_CONTENT=false` when prompts and
outputs should not leave the runtime.

## What appears in Bindle

- one trace for the Bob-built agent run;
- model calls, repository/tool calls, retries and failures as steps;
- IBM Bob as the detected framework in Runs and Agents;
- normal cost, security, evaluation and release evidence;
- the same replay, dataset and evaluator workflow as other agents.

If only the Bob editor is being used and no agent runtime emits OTLP, there is
no trace for Bindle to ingest. In that case, instrument the deployed or local
agent process rather than the editor.
