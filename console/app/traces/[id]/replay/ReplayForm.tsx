'use client';

import { useActionState, useState } from 'react';
import { Button } from '@heroui/react';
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
      <section className="panel stack">
        <h2>Model</h2>
        <div className="filters" style={{ marginBottom: 0 }}>
          <label>
            Provider{' '}
            <select name="provider" defaultValue={props.provider}>
              <option value="anthropic">Anthropic</option>
              <option value="openai">OpenAI</option>
            </select>
          </label>
          <label>
            Model <input name="model" defaultValue={props.model} required style={{ width: 260 }} spellCheck={false} />
          </label>
          <label>
            Max output tokens <input name="max_tokens" inputMode="numeric" placeholder="2048" style={{ width: 90 }} />
          </label>
        </div>
        <label style={{ display: 'grid', gap: 4, maxWidth: 520 }}>
          Your API key for this provider
          <input name="api_key" type="password" autoComplete="off" required spellCheck={false} placeholder="used for this replay only" />
        </label>
        <p className="sub" style={{ margin: 0 }}>
          The key is sent to the provider for this one request and never stored or logged. You pay the provider for the call. The replay
          isn&apos;t saved.
        </p>
      </section>

      <section className="panel stack">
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
              <select aria-label={`Turn ${i + 1} role`} value={m.role} onChange={(e) => set(i, { role: e.target.value as ReplayMessage['role'] })}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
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
            <textarea
              aria-label={`Turn ${i + 1} text`}
              value={m.content}
              onChange={(e) => set(i, { content: e.target.value })}
              rows={Math.min(14, Math.max(3, m.content.split('\n').length + 1))}
              className="mono"
              spellCheck={false}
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
    <section className="panel stack replay-matrix-panel" aria-labelledby="replay-matrix-heading">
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
          <input type="checkbox" name="use_recorded_tools" />
          <span>
            <strong>Use recorded tool results</strong>
            <span className="sub">Opt in to redacted tool results captured before this step. Partial recordings are reported.</span>
          </span>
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
              <label>
                Label
                <input value={variant.label} onChange={(event) => update(index, { label: event.target.value })} maxLength={120} />
              </label>
              <div className="filters replay-matrix-fields">
                <label>
                  Provider
                  <select value={variant.provider} onChange={(event) => update(index, { provider: event.target.value as MatrixDraft['provider'] })}>
                    <option value="anthropic">Anthropic</option>
                    <option value="openai">OpenAI</option>
                  </select>
                </label>
                <label>
                  Model
                  <input value={variant.model} onChange={(event) => update(index, { model: event.target.value })} required spellCheck={false} />
                </label>
              </div>
              <label>
                API key for this variant
                <input type="password" value={variant.api_key} onChange={(event) => update(index, { api_key: event.target.value })} autoComplete="off" required spellCheck={false} />
              </label>
              <label>
                Prompt override <span className="sub">(optional)</span>
                <textarea value={variant.prompt} onChange={(event) => update(index, { prompt: event.target.value })} rows={3} placeholder="Use the captured prompt" />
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
      <div className="replay-matrix-results">
        {res.results.map((item) => (
          <section className="panel stack" key={item.id}>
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
      <section className="panel stack">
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
      <section className="panel stack">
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
