'use server';

import { revalidatePath } from 'next/cache';
import { ApiError, api } from '@/lib/api';
import { assertSameOrigin } from '@/lib/auth';

export type ReviewActionState = { kind: 'idle' } | { kind: 'done'; message: string } | { kind: 'error'; message: string };

function message(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 400) return e.message;
    if (e.status === 404) return 'That review case or run no longer exists.';
    if (e.status === 401) return 'Your session expired. Sign in again.';
  }
  return 'Something went wrong. Please try again.';
}

export async function decideReviewAction(_: ReviewActionState, form: FormData): Promise<ReviewActionState> {
  try {
    await assertSameOrigin();
    const id = String(form.get('id') ?? '');
    const decision = String(form.get('decision') ?? '');
    if (decision !== 'accepted' && decision !== 'rejected' && decision !== 'uncertain') return { kind: 'error', message: 'Choose an adjudication.' };
    const outcome = String(form.get('outcome_success') ?? '');
    await api.decideReviewCase(id, {
      decision,
      label: String(form.get('label') ?? '').trim(),
      comment: String(form.get('comment') ?? '').trim(),
      ...(outcome === 'true' || outcome === 'false' ? { outcome_success: outcome === 'true' } : {}),
    });
    revalidatePath('/review');
    return { kind: 'done', message: 'Review saved.' };
  } catch (e) {
    return { kind: 'error', message: message(e) };
  }
}

export async function promoteReviewAction(_: ReviewActionState, form: FormData): Promise<ReviewActionState> {
  try {
    await assertSameOrigin();
    await api.promoteReviewCase(String(form.get('id') ?? ''), String(form.get('dataset_id') ?? ''));
    revalidatePath('/review');
    return { kind: 'done', message: 'Added to the dataset.' };
  } catch (e) {
    return { kind: 'error', message: message(e) };
  }
}
