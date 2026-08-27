import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { recordAdminAction, requireAdmin } from '@/lib/admin';
import { hashPassword } from '@/auth';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

const TEMP_PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateTempPassword(length = 10): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (const byte of bytes) out += TEMP_PASSWORD_ALPHABET[byte % TEMP_PASSWORD_ALPHABET.length];
  return out;
}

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
    .returning({ id: schema.users.id, username: schema.users.username, role: schema.users.role, bannedAt: schema.users.bannedAt });
  if (updated.length === 0) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }

  const user = updated[0];
  const action = patch.role === 'admin' ? 'user.promote'
    : patch.role === 'user' ? 'user.demote'
    : patch.bannedAt ? 'user.ban'
    : 'user.unban';
  await recordAdminAction(guard, action, user.username, { userId: id });
  return NextResponse.json({ ok: true, user });
}

/** Reset a user's password to a one-time temp password (shown to the admin only). */
export async function POST(request: Request, { params }: Params) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await params;

  let body: { newPassword?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const custom = body?.newPassword;
  if (custom !== undefined && (typeof custom !== 'string' || custom.length < 8 || custom.length > 64)) {
    return NextResponse.json({ error: 'invalid-password' }, { status: 400 });
  }

  const tempPassword = custom ?? generateTempPassword();
  const updated = await db()
    .update(schema.users)
    .set({ passwordHash: await hashPassword(tempPassword), updatedAt: new Date() })
    .where(eq(schema.users.id, id))
    .returning({ id: schema.users.id, username: schema.users.username });
  if (updated.length === 0) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }

  await recordAdminAction(guard, 'user.password_reset', updated[0].username, { userId: id });
  return NextResponse.json({ ok: true, tempPassword });
}
