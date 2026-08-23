import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db, isDbConfigured, schema } from '@/db';
import { auth } from '@/auth';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const { id } = await params;
  const session = await auth();
  const [row] = await db().select().from(schema.maps).where(eq(schema.maps.id, id)).limit(1);
  if (!row || (row.visibility === 'private' && row.ownerId !== session?.user?.id)) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }
  return NextResponse.json({
    id: row.id,
    name: row.name,
    width: row.width,
    height: row.height,
    visibility: row.visibility,
    mine: row.ownerId === session?.user?.id,
    data: row.data,
  });
}

export async function PATCH(request: Request, { params }: Params) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let body: { visibility?: string; name?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }

  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (body?.name) patch.name = String(body.name).slice(0, 40);
  if (body?.visibility === 'public' || body?.visibility === 'private') patch.visibility = body.visibility;

  const updated = await db()
    .update(schema.maps)
    .set(patch)
    .where(and(eq(schema.maps.id, id), eq(schema.maps.ownerId, session.user.id)))
    .returning({ id: schema.maps.id });
  if (updated.length === 0) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: Request, { params }: Params) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const deleted = await db()
    .delete(schema.maps)
    .where(and(eq(schema.maps.id, id), eq(schema.maps.ownerId, session.user.id)))
    .returning({ id: schema.maps.id });
  if (deleted.length === 0) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
