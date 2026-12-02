'use server';

import { ApiError, api } from '@/lib/api';
import { assertSameOrigin } from '@/lib/auth';
import type { PassportPreflight } from '@/lib/passports';

export type PreflightState =
  | { kind: 'idle' }
  | { kind: 'result'; preflight: PassportPreflight }
  | { kind: 'error'; message: string };

export async function passportPreflightAction(_: PreflightState, form: FormData): Promise<PreflightState> {
  try {
    await assertSameOrigin();
    const window = String(form.get('window') ?? '7d');
    const raw = String(form.get('passport') ?? '');
    let proposed: object;
    try {
      proposed = JSON.parse(raw) as object;
      if (!proposed || Array.isArray(proposed)) throw new Error();
    } catch {
      return { kind: 'error', message: 'Enter a valid passport JSON document.' };
    }
    const response = await api.passportPreflight(window, proposed);
    return response.ok ? { kind: 'result', preflight: response.preflight } : { kind: 'error', message: response.error };
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return { kind: 'error', message: 'Only owners and admins can run a passport preflight.' };
    if (error instanceof ApiError && error.status === 400) return { kind: 'error', message: error.message };
    return { kind: 'error', message: 'Could not run the historical preflight.' };
  }
}
