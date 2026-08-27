import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { recordAdminAction, requireAdmin } from '@/lib/admin';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await params;

  let body: { visibility?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!body?.visibility || !['private', 'public', 'official'].includes(body.visibility)) {
    return NextResponse.json({ error: 'invalid-visibility' }, { status: 400 });
  }

  const updated = await db()
    .update(schema.maps)
    .set({ visibility: body.visibility, updatedAt: new Date() })
    .where(eq(schema.maps.id, id))
    .returning({ id: schema.maps.id, name: schema.maps.name });
  if (updated.length === 0) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }
  await recordAdminAction(guard, 'map.visibility', updated[0].name, { mapId: id, visibility: body.visibility });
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
