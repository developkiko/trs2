import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { getPublicProfile, isUserId } from '@/lib/social';

export const runtime = 'nodejs';

/** Public player profile (privacy-aware): GET /api/users/[id]/profile */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUserId(id)) {
    return NextResponse.json({ error: 'bad-id' }, { status: 400 });
  }
  const session = await auth().catch(() => null);
  const viewerId = session?.user?.id ?? null;
  const viewerIsSelfOrAdmin = viewerId === id || session?.user?.role === 'admin';
  const profile = await getPublicProfile(id, Boolean(viewerIsSelfOrAdmin));
  if (!profile) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }
  return NextResponse.json(profile);
}
