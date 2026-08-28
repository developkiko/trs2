import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { recordAdminAction, requireAdmin } from '@/lib/admin';
import { adjustBalance } from '@/lib/supporters';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

/** Admin credit/debit of the internal balance (signed delta, USD). */
export async function PUT(request: Request, { params }: Params) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await params;

  let body: { deltaUsd?: number; note?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const deltaUsd = Number(body?.deltaUsd);
  if (!Number.isFinite(deltaUsd) || deltaUsd === 0 || Math.abs(deltaUsd) > 100_000) {
    return NextResponse.json({ error: 'invalid-amount' }, { status: 400 });
  }

  const [user] = await db()
    .select({ id: schema.users.id, username: schema.users.username })
    .from(schema.users)
    .where(eq(schema.users.id, id))
    .limit(1);
  if (!user) return NextResponse.json({ error: 'not-found' }, { status: 404 });

  const balanceUsd = await adjustBalance(id, Math.round(deltaUsd * 100) / 100);
  await recordAdminAction(guard, 'user.balance', user.username, {
    deltaUsd: Math.round(deltaUsd * 100) / 100,
    balanceUsd,
  });
  return NextResponse.json({ ok: true, balanceUsd });
}
