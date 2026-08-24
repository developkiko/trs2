import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, isDbConfigured, schema } from '@/db';
import { auth } from '@/auth';

export const runtime = 'nodejs';

export async function GET() {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const [user] = await db()
    .select({ settings: schema.users.settings })
    .from(schema.users)
    .where(eq(schema.users.id, session.user.id))
    .limit(1);
  return NextResponse.json({ settings: user?.settings ?? {} });
}

export async function PUT(request: Request) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  let body: { settings?: unknown } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!body?.settings || typeof body.settings !== 'object') {
    return NextResponse.json({ error: 'bad-json' }, { status: 400 });
  }
  await db()
    .update(schema.users)
    .set({ settings: body.settings as Record<string, unknown>, updatedAt: new Date() })
    .where(eq(schema.users.id, session.user.id));
  return NextResponse.json({ ok: true });
}
