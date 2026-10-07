import { NextResponse } from 'next/server';
import { count, desc, eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { ensureMapReviewColumns, requireAdmin } from '@/lib/admin';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  await ensureMapReviewColumns();
  const params = new URL(request.url).searchParams;
  const withData = params.get('data') === '1';
  const statusFilter = params.get('status');
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const limit = Math.max(1, Math.min(100, Number(params.get('limit') ?? 50) || 50));
  const [{ value: total }] = await db().select({ value: count() }).from(schema.maps);

  const rows = await db()
    .select({
      id: schema.maps.id,
      name: schema.maps.name,
      width: schema.maps.width,
      height: schema.maps.height,
      visibility: schema.maps.visibility,
      status: schema.maps.status,
      reviewNote: schema.maps.reviewNote,
      reviewedAt: schema.maps.reviewedAt,
      playsCount: schema.maps.playsCount,
      createdAt: schema.maps.createdAt,
      updatedAt: schema.maps.updatedAt,
      ownerName: schema.users.username,
      ...(withData ? { data: schema.maps.data } : {}),
    })
    .from(schema.maps)
    .leftJoin(schema.users, eq(schema.users.id, schema.maps.ownerId))
    .where(statusFilter ? eq(schema.maps.status, statusFilter) : undefined)
    .orderBy(desc(schema.maps.updatedAt))
    .limit(limit)
    .offset((page - 1) * limit);

  return NextResponse.json({ maps: rows, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
}
