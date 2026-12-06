'use client';

import { useActionState, useState } from 'react';
import { Button, Checkbox, Input, Label, ListBox, Select, TextArea, TextField } from '@heroui/react';
import { formatCost, formatCount, formatDuration } from '@/lib/format';
import { type ReplayMatrixResponse, type ReplayMessage, hasRedactions } from '@/lib/replay';
import { HistoryIcon, MoreIcon, XCircleIcon } from '@/components/Icons';
import { replayAction, replayMatrixAction, type ReplayMatrixState, type ReplayState } from './actions';

const ROLES: ReplayMessage['role'][] = ['system', 'user', 'assistant', 'tool'];

export function ReplayForm(props: { traceId: string; stepId: string; messages: ReplayMessage[]; provider: 'anthropic' | 'openai'; model: string; originalOutput: string }) {
  const [state, action, pending] = useActionState<ReplayState, FormData>(replayAction, { kind: 'idle' });
  const [msgs, setMsgs] = useState<ReplayMessage[]>(props.messages);
  const set = (i: number, patch: Partial<ReplayMessage>) => setMsgs((ms) => ms.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const redacted = hasRedactions(msgs);

  return (
    <>
      <form action={action} className="stack">
      <input type="hidden" name="trace_id" value={props.traceId} />
      <input type="hidden" name="step_id" value={props.stepId} />
      <input type="hidden" name="messages" value={JSON.stringify(msgs)} />
      <section className="bindle-surface stack">
        <h2>Model</h2>
        <div className="filters" style={{ marginBottom: 0 }}>
          <Select name="provider" defaultSelectedKey={props.provider} variant="secondary">
            <Label>Provider</Label>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover><ListBox>
              <ListBox.Item id="anthropic" textValue="Anthropic">Anthropic<ListBox.ItemIndicator /></ListBox.Item>
              <ListBox.Item id="openai" textValue="OpenAI">OpenAI<ListBox.ItemIndicator /></ListBox.Item>
            </ListBox></Select.Popover>
          </Select>
          <TextField name="model" defaultValue={props.model} isRequired style={{ width: 260 }}>
            <Label>Model</Label><Input spellCheck={false} variant="secondary" />
          </TextField>
          <TextField name="max_tokens" style={{ width: 90 }}>
            <Label>Max output tokens</Label><Input inputMode="numeric" placeholder="2048" variant="secondary" />
          </TextField>
        </div>
        <TextField name="api_key" style={{ maxWidth: 520 }} isRequired>
          <Label>Your API key for this provider</Label>
          <Input type="password" autoComplete="off" spellCheck={false} placeholder="used for this replay only" variant="secondary" />
        </TextField>
        <p className="sub" style={{ margin: 0 }}>
          The key is sent to the provider for this one request and never stored or logged. You pay the provider for the call. The replay
          isn&apos;t saved.
        </p>
      </section>

      <section className="bindle-surface stack">
        <h2>Conversation</h2>
        {redacted ? (
          <div className="notice" role="note">
            <span aria-hidden="true">🛡</span>
            <div>
              Redacted values stay redacted: Bindle never stored the originals. Replace <code>[REDACTED:…]</code> markers with test values if the
              answer depends on them.
            </div>
          </div>
        ) : null}
        {msgs.map((m, i) => (
          <div key={i} className="replay-turn">
            <div className="filters" style={{ marginBottom: 4 }}>
              <Select aria-label={`Turn ${i + 1} role`} selectedKey={m.role} onSelectionChange={(key) => set(i, { role: String(key) as ReplayMessage['role'] })} variant="secondary">
                <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                <Select.Popover><ListBox>{ROLES.map((r) => <ListBox.Item key={r} id={r} textValue={r}>{r}<ListBox.ItemIndicator /></ListBox.Item>)}</ListBox></Select.Popover>
              </Select>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                isIconOnly
                onPress={() => setMsgs((ms) => ms.filter((_, j) => j !== i))}
                aria-label={`Remove turn ${i + 1}`}
              >
                <XCircleIcon />
              </Button>
            </div>
            <TextArea
              aria-label={`Turn ${i + 1} text`}
              value={m.content}
              onChange={(e) => set(i, { content: e.target.value })}
              rows={Math.min(14, Math.max(3, m.content.split('\n').length + 1))}
              className="mono"
              spellCheck={false}
              variant="secondary"
            />
          </div>
        ))}
        <div>
          <Button type="button" variant="secondary" onPress={() => setMsgs((ms) => [...ms, { role: 'user', content: '' }])}>
            <MoreIcon />
            Add turn
          </Button>
        </div>
        <p className="sub" style={{ margin: 0 }}>
          Tool calls and results are sent as text; tool definitions aren&apos;t replayed.
        </p>
      </section>

      <div className="filters" style={{ marginBottom: 0 }}>
        <Button type="submit" variant="primary" isDisabled={pending}>
          <HistoryIcon />
          {pending ? 'Running…' : 'Run replay'}
        </Button>
      </div>
      {state.kind === 'error' ? (
        <div className="notice notice-error" role="alert">
          <span aria-hidden="true">✕</span>
          <div>{state.message}</div>
        </div>
      ) : null}
      {state.kind === 'done' ? <Comparison res={state.res} /> : null}
      </form>
      <ReplayMatrixForm
        traceId={props.traceId}
        stepId={props.stepId}
        messages={props.messages}
        provider={props.provider}
        model={props.model}
      />
    </>
  );
}

type MatrixDraft = {
  id: string;
  label: string;
  provider: 'anthropic' | 'openai';
  model: string;
  api_key: string;
  prompt: string;
};

function ReplayMatrixForm({ traceId, stepId, messages, provider, model }: { traceId: string; stepId: string; messages: ReplayMessage[]; provider: 'anthropic' | 'openai'; model: string }) {
  const [state, action, pending] = useActionState<ReplayMatrixState, FormData>(replayMatrixAction, { kind: 'idle' });
  const [variants, setVariants] = useState<MatrixDraft[]>([
    { id: 'candidate-a', label: 'Candidate A', provider, model, api_key: '', prompt: '' },
    { id: 'candidate-b', label: 'Candidate B', provider, model, api_key: '', prompt: '' },
  ]);
  const update = (index: number, patch: Partial<MatrixDraft>) => {
    setVariants((current) => current.map((variant, i) => (i === index ? { ...variant, ...patch } : variant)));
  };

  return (
    <section className="bindle-surface stack replay-matrix-panel" aria-labelledby="replay-matrix-heading">
      <div>
        <h2 id="replay-matrix-heading">Replay matrix</h2>
        <p className="sub">Run two to four bounded counterfactuals with customer-supplied keys. Results are returned for comparison and never stored.</p>
      </div>
      <form action={action} className="stack">
        <input type="hidden" name="trace_id" value={traceId} />
        <input type="hidden" name="step_id" value={stepId} />
        <input type="hidden" name="messages" value={JSON.stringify(messages)} />
        <input type="hidden" name="variants" value={JSON.stringify(variants)} />
        <label className="replay-matrix-cassette">
          <Checkbox name="use_recorded_tools" variant="secondary">
            <Checkbox.Content>
              <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
              <span><strong>Use recorded tool results</strong><span className="sub">Opt in to redacted tool results captured before this step. Partial recordings are reported.</span></span>
            </Checkbox.Content>
          </Checkbox>
        </label>
        <div className="replay-matrix-grid">
          {variants.map((variant, index) => (
            <div className="replay-matrix-variant" key={variant.id}>
              <div className="replay-matrix-variant-head">
                <strong>{variant.label || `Variant ${index + 1}`}</strong>
                {variants.length > 2 ? (
                  <Button type="button" size="sm" variant="tertiary" isIconOnly onPress={() => setVariants((current) => current.filter((_, i) => i !== index))} aria-label={`Remove ${variant.label || `variant ${index + 1}`}`}>
                    <XCircleIcon />
                  </Button>
                ) : null}
              </div>
              <TextField value={variant.label} onChange={(value) => update(index, { label: value })}>
                <Label>Label</Label><Input maxLength={120} variant="secondary" />
              </TextField>
              <div className="filters replay-matrix-fields">
                <label>
                  Provider
                  <Select selectedKey={variant.provider} onSelectionChange={(key) => update(index, { provider: String(key) as MatrixDraft['provider'] })} variant="secondary">
                    <Label>Provider</Label>
                    <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                    <Select.Popover><ListBox>
                      <ListBox.Item id="anthropic" textValue="Anthropic">Anthropic<ListBox.ItemIndicator /></ListBox.Item>
                      <ListBox.Item id="openai" textValue="OpenAI">OpenAI<ListBox.ItemIndicator /></ListBox.Item>
                    </ListBox></Select.Popover>
                  </Select>
                </label>
                <label>
                  Model
                  <Input value={variant.model} onChange={(event) => update(index, { model: event.target.value })} required spellCheck={false} variant="secondary" />
                </label>
              </div>
              <label>
                API key for this variant
                <Input type="password" value={variant.api_key} onChange={(event) => update(index, { api_key: event.target.value })} autoComplete="off" required spellCheck={false} variant="secondary" />
              </label>
              <label>
                Prompt override <span className="sub">(optional)</span>
                <TextArea value={variant.prompt} onChange={(event) => update(index, { prompt: event.target.value })} rows={3} placeholder="Use the captured prompt" variant="secondary" />
              </label>
            </div>
          ))}
        </div>
        <div className="filters replay-matrix-actions">
          {variants.length < 4 ? (
            <Button type="button" variant="secondary" onPress={() => setVariants((current) => [...current, { id: `candidate-${String.fromCharCode(97 + current.length)}`, label: `Candidate ${String.fromCharCode(65 + current.length)}`, provider, model, api_key: '', prompt: '' }])}>
              <MoreIcon />
              Add variant
            </Button>
          ) : null}
          <Button type="submit" variant="primary" isDisabled={pending}>
            <HistoryIcon />
            {pending ? 'Running matrix…' : 'Run matrix'}
          </Button>
        </div>
        <p className="sub" style={{ margin: 0 }}>Each key is sent for this matrix only, is never stored or logged, and may incur provider charges.</p>
      </form>
      {state.kind === 'error' ? (
        <div className="notice notice-error" role="alert"><span aria-hidden="true">✕</span><div>{state.message}</div></div>
      ) : null}
      {state.kind === 'done' ? <MatrixComparison res={state.res} /> : null}
    </section>
  );
}

function MatrixComparison({ res }: { res: ReplayMatrixResponse }) {
  const arena = res.arena_summary;
  const signedDuration = (ms: number | undefined) => {
    if (ms === undefined || ms === 0) return '';
    return ` (${ms > 0 ? '+' : '−'}${formatDuration(Math.abs(ms))})`;
  };
  const signedCost = (usd: number | undefined) => {
    if (usd === undefined || usd === 0) return '';
    return ` (${usd > 0 ? '+' : '−'}${formatCost(Math.abs(usd), false)})`;
  };
  return (
    <div className="stack" aria-live="polite">
      <div className="replay-matrix-result-summary">
        <strong>{res.results.filter((item) => item.result).length} variants completed</strong>
        <span className="sub">
          {res.behavioral_summary.distinct_outputs} distinct outputs · {res.behavioral_summary.changed_variants} changed from the original · policy impact unknown
          {' · '}
          {res.tool_coverage === 'not_requested' ? 'no recorded tools' : `${res.tool_calls_used} recorded tools (${res.tool_coverage})`}
        </span>
      </div>
      <section className="bindle-surface stack" aria-labelledby="arena-summary-heading">
        <div>
          <h3 id="arena-summary-heading">Operational comparison</h3>
          <p className="sub">Deterministic signals only. Bindle does not decide which answer is better without an evaluator.</p>
        </div>
        <div className="ctx-stats">
          <span>Completed <b>{arena.completed}</b></span>
          <span>Failed <b>{arena.failed}</b></span>
          <span>Lowest cost <b>{arena.lowest_cost_id || 'no unambiguous result'}</b></span>
          <span>Lowest latency <b>{arena.lowest_latency_id || 'no unambiguous result'}</b></span>
        </div>
        <div className="table-scroll">
          <table className="data-table replay-arena-table">
            <thead>
              <tr>
                <th scope="col">Variant</th>
                <th scope="col">Status</th>
                <th scope="col">Latency</th>
                <th scope="col">Cost</th>
                <th scope="col">Behavior</th>
              </tr>
            </thead>
            <tbody>
              {arena.metrics.map((metric) => (
                <tr key={metric.id}>
                  <th scope="row">{metric.label || metric.id}</th>
                  <td>{metric.status}</td>
                  <td>
                    {metric.status === 'completed'
                      ? `${formatDuration(metric.latency_ms || 0)}${signedDuration(metric.latency_delta_ms)}`
                      : '—'}
                  </td>
                  <td>
                    {metric.cost_known
                      ? `${formatCost(metric.cost_usd, false)}${signedCost(metric.cost_delta_usd)}`
                      : 'unknown'}
                  </td>
                  <td>{metric.status === 'completed' ? (metric.output_changed ? 'changed' : 'unchanged') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <div className="replay-matrix-results">
        {res.results.map((item) => (
          <section className="bindle-surface stack" key={item.id}>
            <h3>{item.label || item.id}</h3>
            {item.error ? <div className="notice notice-error" role="alert"><span aria-hidden="true">✕</span><div>{item.error}</div></div> : item.result ? (
              <>
                <div className="ctx-stats">
                  <span>Model <b>{item.result.model}</b></span>
                  <span>Cost <b>{item.cost_known ? formatCost(item.cost_usd, false) : 'unknown'}</b></span>
                  <span>Took <b>{formatDuration(item.result.latency_ms)}</b></span>
                  <span>Output <b>{item.output_changed ? 'changed' : 'unchanged'}</b></span>
                </div>
                <pre className="payload">{item.result.output || '(empty answer)'}</pre>
              </>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  );
}

function Comparison({ res }: { res: import('@/lib/replay').ReplayResponse }) {
  const o = res.original;
  const r = res.result;
  return (
    <div className="grid-2" aria-live="polite">
      <section className="bindle-surface stack">
        <h2>Original</h2>
        <div className="ctx-stats">
          <span>
            Model <b>{o.model || 'unknown'}</b>
          </span>
          <span>
            Tokens <b>{formatCount(o.input_tokens)}</b> in · <b>{formatCount(o.output_tokens)}</b> out
          </span>
          <span>
            Cost <b>{o.cost_known ? formatCost(o.cost_usd, false) : 'unknown'}</b>
          </span>
          <span>
            Took <b>{formatDuration(o.duration_ms)}</b>
          </span>
        </div>
        <pre className="payload">{o.output || 'No output was captured.'}</pre>
      </section>
      <section className="bindle-surface stack">
        <h2>Replay</h2>
        <div className="ctx-stats">
          <span>
            Model <b>{r.model}</b>
          </span>
          <span>
            Tokens <b>{formatCount(r.input_tokens)}</b> in · <b>{formatCount(r.output_tokens)}</b> out
          </span>
          <span>
            Cost <b>{res.cost_known ? formatCost(res.cost_usd, false) : 'unknown'}</b>
          </span>
          <span>
            Took <b>{formatDuration(r.latency_ms)}</b>
          </span>
          {r.stop_reason ? (
            <span>
              Stopped <b>{r.stop_reason}</b>
            </span>
          ) : null}
        </div>
        <pre className="payload">{r.output || '(empty answer)'}</pre>
      </section>
    </div>
  );
}
