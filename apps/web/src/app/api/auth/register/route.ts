import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, isDbConfigured, schema } from '@/db';
import { hashPassword } from '@/auth';
import { getSiteSettings } from '@/lib/site-settings';

export const runtime = 'nodejs';

const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'username too short')
    .max(20, 'username too long')
    .regex(/^[a-zA-Z0-9_\-.]+$/, 'username: letters, digits, _ - . only'),
  password: z.string().min(6, 'password too short').max(128),
});

export async function POST(request: Request) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'auth-unavailable' }, { status: 503 });
  }
  if (!(await getSiteSettings()).registrationOpen) {
    return NextResponse.json({ error: 'registration-closed' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'bad-json' }, { status: 400 });
  }

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'invalid' }, { status: 400 });
  }

  const username = parsed.data.username.toLowerCase();
  const [existing] = await db()
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.username, username))
    .limit(1);
  if (existing) {
    return NextResponse.json({ error: 'username-taken' }, { status: 409 });
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const [user] = await db()
    .insert(schema.users)
    .values({ username, passwordHash, displayName: parsed.data.username, role: 'user' })
    .returning({ id: schema.users.id, username: schema.users.username });

  await db().insert(schema.userStats).values({ userId: user.id }).onConflictDoNothing();

  return NextResponse.json({ ok: true, id: user.id, username: user.username }, { status: 201 });
}
