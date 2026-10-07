import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { mapUploadSchema } from '@/lib/mapSchema';
import { ensureMapReviewColumns, recordAdminAction, requireAdmin } from '@/lib/admin';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

/** Full map data for the admin — works for ANY map, including other players' private ones. */
export async function GET(_request: Request, { params }: Params) {
  await ensureMapReviewColumns();
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await params;
  const [row] = await db()
    .select({
      id: schema.maps.id,
      name: schema.maps.name,
      width: schema.maps.width,
      height: schema.maps.height,
      visibility: schema.maps.visibility,
      status: schema.maps.status,
      reviewNote: schema.maps.reviewNote,
      playsCount: schema.maps.playsCount,
      createdAt: schema.maps.createdAt,
      updatedAt: schema.maps.updatedAt,
      ownerName: schema.users.username,
      data: schema.maps.data,
    })
    .from(schema.maps)
    .leftJoin(schema.users, eq(schema.users.id, schema.maps.ownerId))
    .where(eq(schema.maps.id, id))
    .limit(1);
  if (!row) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }
  return NextResponse.json(row);
}

export async function PATCH(request: Request, { params }: Params) {
  await ensureMapReviewColumns();
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await params;

  let body: {
    visibility?: string;
    moderate?: 'approve' | 'reject';
    note?: string;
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
  if (!body) return NextResponse.json({ error: 'bad-json' }, { status: 400 });
  if (body.visibility !== undefined && !['private', 'public', 'official'].includes(body.visibility)) {
    return NextResponse.json({ error: 'invalid-visibility' }, { status: 400 });
  }

  if (body.moderate) {
    const note = String(body.note ?? '').slice(0, 200);
    const status = body.moderate === 'approve' ? 'approved' : 'rejected';
    if (status === 'rejected' && !note) {
      return NextResponse.json({ error: 'need-reason' }, { status: 400 });
    }
    const updated = await db()
      .update(schema.maps)
      .set({ status, reviewNote: status === 'approved' ? null : note, reviewedAt: new Date(), updatedAt: new Date() })
      .where(eq(schema.maps.id, id))
      .returning({ id: schema.maps.id, name: schema.maps.name });
    if (updated.length === 0) {
      return NextResponse.json({ error: 'not-found' }, { status: 404 });
    }
    await recordAdminAction(guard, body.moderate === 'approve' ? 'map.approve' : 'map.reject', updated[0].name, {
      mapId: id,
      note: note || undefined,
    });
    return NextResponse.json({ ok: true });
  }

  const patch: Record<string, unknown> = { updatedAt: new Date() };

  if (body.tilesB64 !== undefined || body.units !== undefined) {
    // content update: the payload must be a complete, valid map
    const [row] = await db()
      .select({ name: schema.maps.name, width: schema.maps.width, height: schema.maps.height, data: schema.maps.data })
      .from(schema.maps)
      .where(eq(schema.maps.id, id))
      .limit(1);
    if (!row) {
      return NextResponse.json({ error: 'not-found' }, { status: 404 });
    }
    const parsed = mapUploadSchema.safeParse({
      name: body.name ?? row.name,
      width: body.width ?? row.width,
      height: body.height ?? row.height,
      tilesB64: body.tilesB64 ?? String((row.data as { tilesB64?: string } | null)?.tilesB64 ?? ''),
      units: body.units ?? [],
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
  } else if (body.name !== undefined) {
    patch.name = String(body.name).slice(0, 40);
  }

  if (body.visibility !== undefined) {
    patch.visibility = body.visibility;
    if (body.visibility === 'official' || body.visibility === 'public') {
      patch.status = 'approved';
      patch.reviewNote = null;
      patch.reviewedAt = new Date();
    }
  }

  if (Object.keys(patch).length === 1) {
    return NextResponse.json({ error: 'nothing-to-update' }, { status: 400 });
  }

  const updated = await db()
    .update(schema.maps)
    .set(patch)
    .where(eq(schema.maps.id, id))
    .returning({ id: schema.maps.id, name: schema.maps.name });
  if (updated.length === 0) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }
  await recordAdminAction(guard, patch.data ? 'map.update' : 'map.visibility', updated[0].name, {
    mapId: id,
    visibility: body.visibility,
    content: Boolean(patch.data),
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: Request, { params }: Params) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await params;
  const deleted = await db()
    .delete(schema.maps)
    .where(eq(schema.maps.id, id))
    .returning({ id: schema.maps.id, name: schema.maps.name });
  if (deleted.length === 0) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }
  await recordAdminAction(guard, 'map.delete', deleted[0].name, { mapId: id });
  return NextResponse.json({ ok: true });
}
