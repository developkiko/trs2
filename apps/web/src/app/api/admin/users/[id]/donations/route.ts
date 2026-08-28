import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { recordAdminAction, requireAdmin } from '@/lib/admin';
import { addDonation } from '@/lib/supporters';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

/** Manually record a donation (payment-platform webhooks will post here later). */
export async function POST(request: Request, { params }: Params) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await params;

  let body: { amountUsd?: number; grantsDays?: number; source?: string; note?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const amountUsd = Number(body?.amountUsd);
  const grantsDays = Number(body?.grantsDays ?? 30);
  if (!Number.isFinite(amountUsd) || amountUsd <= 0 || amountUsd > 100_000) {
    return NextResponse.json({ error: 'invalid-amount' }, { status: 400 });
  }
  if (!Number.isInteger(grantsDays) || grantsDays <= 0 || grantsDays > 3_650) {
    return NextResponse.json({ error: 'invalid-days' }, { status: 400 });
  }
  const source = typeof body?.source === 'string' && body.source.length <= 32 ? body.source : 'manual';
  const note = typeof body?.note === 'string' ? body.note.slice(0, 160) : '';

  const [user] = await db()
    .select({ id: schema.users.id, username: schema.users.username })
    .from(schema.users)
    .where(eq(schema.users.id, id))
    .limit(1);
  if (!user) return NextResponse.json({ error: 'not-found' }, { status: 404 });

  await addDonation(id, amountUsd, grantsDays, source, note);
  await recordAdminAction(guard, 'user.donation', user.username, { amountUsd, grantsDays, source });
  return NextResponse.json({ ok: true });
}
