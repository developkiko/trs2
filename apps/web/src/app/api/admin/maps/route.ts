import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { requireAdmin } from '@/lib/admin';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  const withData = new URL(request.url).searchParams.get('data') === '1';

  const rows = await db()
    .select({
      id: schema.maps.id,
      name: schema.maps.name,
      width: schema.maps.width,
      height: schema.maps.height,
      visibility: schema.maps.visibility,
      playsCount: schema.maps.playsCount,
      createdAt: schema.maps.createdAt,
      updatedAt: schema.maps.updatedAt,
      ownerName: schema.users.username,
      ...(withData ? { data: schema.maps.data } : {}),
    })
    .from(schema.maps)
    .leftJoin(schema.users, eq(schema.users.id, schema.maps.ownerId))
    .orderBy(desc(schema.maps.updatedAt))
    .limit(500);

  return NextResponse.json({ maps: rows });
}
