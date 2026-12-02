'use server';

import { revalidatePath } from 'next/cache';
import { ApiError, api } from '@/lib/api';
import { assertSameOrigin } from '@/lib/auth';
import type { DataPlaneProfile } from '@/lib/dataplanes';

export type DataPlaneActionState = { kind: 'idle' } | { kind: 'saved' } | { kind: 'error'; message: string };

const profiles = new Set<DataPlaneProfile>(['local', 'aws_single_account', 'aws_dedicated', 'self_hosted']);

export async function registerDataPlaneAction(_: DataPlaneActionState, form: FormData): Promise<DataPlaneActionState> {
  try {
    await assertSameOrigin();
    const id = String(form.get('data_plane_id') ?? '').trim();
    const profile = String(form.get('profile') ?? '') as DataPlaneProfile;
    const contractVersion = String(form.get('contract_version') ?? '').trim();
    const retentionDays = Number.parseInt(String(form.get('retention_days') ?? '30'), 10);
    if (!/^[a-z][a-z0-9_-]{2,63}$/.test(id)) return { kind: 'error', message: 'Use 3–64 lowercase letters, numbers, hyphens or underscores for the ID.' };
    if (!profiles.has(profile)) return { kind: 'error', message: 'Choose a supported deployment profile.' };
    if (!contractVersion) return { kind: 'error', message: 'Enter the data-plane contract version.' };
    if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) return { kind: 'error', message: 'Retention must be between 1 and 3650 days.' };
    await api.registerDataPlane({
      data_plane_id: id,
      profile,
      region: String(form.get('region') ?? '').trim() || undefined,
      ingest_endpoint: String(form.get('ingest_endpoint') ?? '').trim() || undefined,
      contract_version: contractVersion,
      retention_days: retentionDays,
    });
    revalidatePath('/settings/data-planes');
    return { kind: 'saved' };
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status === 400 || e.status === 403) return { kind: 'error', message: e.message };
      if (e.status === 401) return { kind: 'error', message: 'Your session expired. Sign in again.' };
    }
    return { kind: 'error', message: 'Could not register the data plane. Please try again.' };
  }
}

export async function assignDataPlaneAction(_: DataPlaneActionState, form: FormData): Promise<DataPlaneActionState> {
  try {
    await assertSameOrigin();
    const id = String(form.get('data_plane_id') ?? '').trim();
    if (!/^[a-z][a-z0-9_-]{2,63}$/.test(id)) return { kind: 'error', message: 'Invalid data-plane ID.' };
    await api.assignDataPlane(id);
    revalidatePath('/settings/data-planes');
    return { kind: 'saved' };
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status === 400 || e.status === 403 || e.status === 404) return { kind: 'error', message: e.message };
      if (e.status === 401) return { kind: 'error', message: 'Your session expired. Sign in again.' };
    }
    return { kind: 'error', message: 'Could not change the active data plane. Please try again.' };
  }
}
