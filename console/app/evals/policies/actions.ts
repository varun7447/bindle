'use server';

import { revalidatePath } from 'next/cache';
import { ApiError, api } from '@/lib/api';
import { assertSameOrigin } from '@/lib/auth';
import type { ReleasePolicyRules } from '@/lib/evals';

export type PolicyActionState = { kind: 'idle' } | { kind: 'done'; message: string; evaluation?: import('@/lib/evals').ReleasePolicyEvaluation } | { kind: 'error'; message: string };

const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return 'Only owners and admins can manage release policies.';
    if (error.status === 409) return error.code === 'expired' ? 'This release policy has expired.' : 'That policy name and version already exists.';
    if (error.status === 400) return error.message;
    if (error.status === 404) return 'That policy no longer exists. Reload the page.';
  }
  return 'Something went wrong. Please try again.';
}

function rules(form: FormData): ReleasePolicyRules {
  return {
    require_evaluations: form.get('require_evaluations') === 'on',
    require_contract: form.get('require_contract') === 'on',
    require_outcomes: form.get('require_outcomes') === 'on',
    require_approval: form.get('require_approval') === 'on',
    require_no_drift: form.get('require_no_drift') === 'on',
    require_process_safety: form.get('require_process_safety') === 'on',
    require_recoverability: form.get('require_recoverability') === 'on',
  };
}

export async function createReleasePolicyAction(_: PolicyActionState, form: FormData): Promise<PolicyActionState> {
  try {
    await assertSameOrigin();
    const expires = text(form, 'expires_at');
    await api.createReleasePolicy({
      name: text(form, 'name'),
      version: Number(text(form, 'version') || 1),
      schema: 'bindle.proof-policy/v1',
      description: text(form, 'description'),
      owner: text(form, 'owner'),
      expires_at: expires ? new Date(`${expires}T23:59:59Z`).toISOString() : undefined,
      rules: rules(form),
    });
    revalidatePath('/evals/policies');
    return { kind: 'done', message: 'Release policy created.' };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export async function addReleasePolicyExceptionAction(_: PolicyActionState, form: FormData): Promise<PolicyActionState> {
  try {
    await assertSameOrigin();
    const id = text(form, 'policy_id');
    const expires = text(form, 'expires_at');
    await api.addReleasePolicyException(id, {
      scope: text(form, 'scope'),
      reason: text(form, 'reason'),
      expires_at: new Date(`${expires}T23:59:59Z`).toISOString(),
    });
    revalidatePath('/evals/policies');
    revalidatePath(`/evals/policies/${id}`);
    return { kind: 'done', message: 'Exception recorded.' };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}

export async function evaluateReleasePolicyAction(_: PolicyActionState, form: FormData): Promise<PolicyActionState> {
  try {
    await assertSameOrigin();
    const result = await api.evaluateReleasePolicy(text(form, 'policy_id'), {
      proof_id: text(form, 'proof_id'),
      ...(text(form, 'exception_id') ? { exception_id: text(form, 'exception_id') } : {}),
    });
    const message = result.decision === 'passed' ? 'Gate passed.' : result.decision === 'exceptioned' ? 'Gate passed with an explicit exception.' : 'Gate blocked.';
    return { kind: 'done', message, evaluation: result };
  } catch (error) {
    return { kind: 'error', message: errorMessage(error) };
  }
}
