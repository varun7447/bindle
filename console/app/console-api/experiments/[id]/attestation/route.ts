// Release attestation download. The API verifies the signature and tenant
// binding before returning this exact stored artifact.
import { type NextRequest } from 'next/server';
import { apiBase } from '@/lib/api';
import { sessionToken } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  if (!/^ex_[0-9a-f]{20}$/.test(id)) return new Response('invalid experiment ID', { status: 400 });
  const token = await sessionToken();
  const res = await fetch(`${apiBase()}/api/experiments/${id}/attestation`, {
    cache: 'no-store',
    headers: token ? { authorization: `Bearer ${token}` } : {},
  }).catch(() => null);
  if (!res) return new Response('Bindle API unreachable', { status: 502 });
  if (!res.ok) return new Response(res.status === 404 ? 'not found' : 'could not export', { status: res.status === 404 || res.status === 401 ? res.status : 502 });
  const body = await res.text();
  return new Response(body, {
    headers: {
      'content-type': 'application/json',
      'content-disposition': `attachment; filename="${id}-attestation.json"`,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
