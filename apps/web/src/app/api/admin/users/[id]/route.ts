import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { requireAdmin } from '@/lib/admin';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await params;

  let body: { role?: string; banned?: boolean } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!body) return NextResponse.json({ error: 'bad-json' }, { status: 400 });

  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (body.role === 'user' || body.role === 'admin') patch.role = body.role;
  if (typeof body.banned === 'boolean') patch.bannedAt = body.banned ? new Date() : null;

  // guard: never demote or ban yourself
  if (id === guard.userId && (patch.role === 'user' || patch.bannedAt)) {
    return NextResponse.json({ error: 'cannot-modify-self' }, { status: 400 });
  }

  const updated = await db()
    .update(schema.users)
    .set(patch)
    .where(eq(schema.users.id, id))
    .returning({ id: schema.users.id, role: schema.users.role, bannedAt: schema.users.bannedAt });
  if (updated.length === 0) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }
  return NextResponse.json({ ok: true, user: updated[0] });
}
