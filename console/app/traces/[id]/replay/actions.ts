'use server';

import { ApiError, api } from '@/lib/api';
import { assertSameOrigin } from '@/lib/auth';
import type { ReplayMatrixResponse, ReplayMessage, ReplayResponse } from '@/lib/replay';

export type ReplayState = { kind: 'idle' } | { kind: 'done'; res: ReplayResponse } | { kind: 'error'; message: string };
export type ReplayMatrixState = { kind: 'idle' } | { kind: 'done'; res: ReplayMatrixResponse } | { kind: 'error'; message: string };

const ROLES = new Set(['system', 'user', 'assistant', 'tool']);

// The provider key passes through this action to the Bindle API for one
// request. It is never stored, logged or returned.
export async function replayAction(_: ReplayState, form: FormData): Promise<ReplayState> {
  try {
    await assertSameOrigin();
    const traceId = String(form.get('trace_id') ?? '');
    const stepId = String(form.get('step_id') ?? '');
    let messages: ReplayMessage[];
    try {
      const raw = JSON.parse(String(form.get('messages') ?? '[]')) as { role?: unknown; content?: unknown }[];
      messages = raw.map((m) => ({ role: (ROLES.has(String(m.role)) ? m.role : 'user') as ReplayMessage['role'], content: String(m.content ?? '') }));
    } catch {
      return { kind: 'error', message: 'Reload the page and try again.' };
    }
    const maxTokens = Number(form.get('max_tokens') || 0);
    const res = await api.replay(traceId, stepId, {
      provider: String(form.get('provider') ?? ''),
      model: String(form.get('model') ?? '').trim(),
      api_key: String(form.get('api_key') ?? '').trim(),
      messages,
      max_tokens: Number.isInteger(maxTokens) && maxTokens > 0 ? maxTokens : 0,
    });
    return { kind: 'done', res };
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status === 400 || e.status === 502) return { kind: 'error', message: e.message };
      if (e.status === 429) return { kind: 'error', message: 'Too many replays. Try again in a minute.' };
      if (e.status === 401) return { kind: 'error', message: 'Your session expired. Sign in again.' };
      if (e.status === 503) return { kind: 'error', message: 'Replay is not configured on this Bindle.' };
    }
    return { kind: 'error', message: 'Could not run the replay. Please try again.' };
  }
}

type MatrixFormVariant = {
  id?: unknown;
  label?: unknown;
  provider?: unknown;
  model?: unknown;
  api_key?: unknown;
  prompt?: unknown;
};

function matrixMessages(base: ReplayMessage[], prompt: string): ReplayMessage[] {
  if (!prompt.trim()) return base;
  const next = base.map((message) => ({ ...message }));
  const index = [...next].map((message) => message.role).lastIndexOf('user');
  const current = index >= 0 ? next[index] : undefined;
  if (current) next[index] = { ...current, content: prompt };
  else next.push({ role: 'user', content: prompt });
  return next;
}

export async function replayMatrixAction(_: ReplayMatrixState, form: FormData): Promise<ReplayMatrixState> {
  try {
    await assertSameOrigin();
    const traceId = String(form.get('trace_id') ?? '');
    const stepId = String(form.get('step_id') ?? '');
    const rawMessages = JSON.parse(String(form.get('messages') ?? '[]')) as { role?: unknown; content?: unknown }[];
    const messages = rawMessages.map((message) => ({
      role: (ROLES.has(String(message.role)) ? message.role : 'user') as ReplayMessage['role'],
      content: String(message.content ?? ''),
    }));
    const rawVariants = JSON.parse(String(form.get('variants') ?? '[]')) as MatrixFormVariant[];
    const variants = rawVariants.map((variant, index) => ({
      id: String(variant.id ?? `variant-${index + 1}`),
      label: String(variant.label ?? ''),
      provider: String(variant.provider ?? ''),
      model: String(variant.model ?? '').trim(),
      api_key: String(variant.api_key ?? '').trim(),
      messages: matrixMessages(messages, String(variant.prompt ?? '')),
      max_tokens: 0,
    })) as Parameters<typeof api.replayMatrix>[2]['variants'];
    const res = await api.replayMatrix(traceId, stepId, {
      variants,
      use_recorded_tools: form.get('use_recorded_tools') === 'on',
    });
    return { kind: 'done', res };
  } catch (e) {
    if (e instanceof SyntaxError) return { kind: 'error', message: 'Reload the page and try again.' };
    if (e instanceof ApiError) {
      if (e.status === 400 || e.status === 502) return { kind: 'error', message: e.message };
      if (e.status === 429) return { kind: 'error', message: 'Too many replays. Try again in a minute.' };
      if (e.status === 401) return { kind: 'error', message: 'Your session expired. Sign in again.' };
      if (e.status === 503) return { kind: 'error', message: 'Replay is not configured on this Bindle.' };
    }
    return { kind: 'error', message: 'Could not run the replay matrix. Please try again.' };
  }
}
