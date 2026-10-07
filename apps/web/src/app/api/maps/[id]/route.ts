import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db, isDbConfigured, schema } from '@/db';
import { auth } from '@/auth';
import { mapUploadSchema } from '@/lib/mapSchema';
import { ensureMapReviewColumns } from '@/lib/admin';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Params) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  await ensureMapReviewColumns();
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
  await ensureMapReviewColumns();
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let body: {
    visibility?: string;
    name?: string;
    width?: number;
    height?: number;
    tilesB64?: string;
    units?: Array<{ type: number; faction: number; x: number; y: number }>;
  } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }

  const patch: Record<string, unknown> = { updatedAt: new Date() };

  if (body?.tilesB64 !== undefined || body?.units !== undefined) {
    // owner content update: the payload must be a complete, valid map
    const [row] = await db()
      .select({ name: schema.maps.name, width: schema.maps.width, height: schema.maps.height, data: schema.maps.data })
      .from(schema.maps)
      .where(and(eq(schema.maps.id, id), eq(schema.maps.ownerId, session.user.id)))
      .limit(1);
    if (!row) {
      return NextResponse.json({ error: 'not-found' }, { status: 404 });
    }
    const parsed = mapUploadSchema.safeParse({
      name: body?.name ?? row.name,
      width: body?.width ?? row.width,
      height: body?.height ?? row.height,
      tilesB64: body?.tilesB64 ?? String((row.data as { tilesB64?: string } | null)?.tilesB64 ?? ''),
      units: body?.units ?? [],
    });
    if (!parsed.success) {
      return NextResponse.json({ error: 'invalid-map' }, { status: 400 });
    }
    if (parsed.data.tilesB64.length < parsed.data.width * parsed.data.height) {
      return NextResponse.json({ error: 'tiles-length-mismatch' }, { status: 400 });
    }
    patch.name = parsed.data.name;
    patch.width = parsed.data.width;
    patch.height = parsed.data.height;
    patch.data = { tilesB64: parsed.data.tilesB64, units: parsed.data.units };
    const [current] = await db()
      .select({ status: schema.maps.status })
      .from(schema.maps)
      .where(eq(schema.maps.id, id))
      .limit(1);
    if (current?.status === 'rejected') {
      patch.status = 'pending';
      patch.reviewNote = null;
      patch.reviewedAt = null;
    }
  } else {
    if (body?.name) patch.name = String(body.name).slice(0, 40);
    if (body?.visibility === 'public' || body?.visibility === 'private') {
      patch.visibility = body.visibility;
      if (body.visibility === 'public') {
        const [current] = await db()
          .select({ role: schema.users.role, status: schema.maps.status })
          .from(schema.maps)
          .leftJoin(schema.users, eq(schema.users.id, schema.maps.ownerId))
          .where(eq(schema.maps.id, id))
          .limit(1);
        // non-admin publishes go through review; admins publish instantly
        if (current?.role === 'admin') {
          patch.status = 'approved';
          patch.reviewNote = null;
          patch.reviewedAt = new Date();
        } else if (current?.status !== 'pending') {
          patch.status = 'pending';
          patch.reviewNote = null;
          patch.reviewedAt = null;
        }
      } else {
        patch.status = 'approved';
        patch.reviewNote = null;
        patch.reviewedAt = null;
      }
    }
  }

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
