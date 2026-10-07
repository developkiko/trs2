import { NextResponse } from 'next/server';
import { and, desc, eq, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { db, isDbConfigured, schema } from '@/db';
import { auth } from '@/auth';
import { mapUploadSchema } from '@/lib/mapSchema';
import { ensureMapReviewColumns } from '@/lib/admin';

export const runtime = 'nodejs';

export async function GET() {
  if (!isDbConfigured()) {
    return NextResponse.json({ maps: [] });
  }
  await ensureMapReviewColumns();
  const session = await auth();
  const userId = session?.user?.id;

  // public lists show only moderation-approved maps; owners always see their own
  const publicApproved = and(
    eq(schema.maps.visibility, 'public'),
    or(eq(schema.maps.status, 'approved'), isNull(schema.maps.status)),
  );
  const rows = await db()
    .select()
    .from(schema.maps)
    .where(userId ? or(publicApproved, eq(schema.maps.ownerId, userId)) : publicApproved)
    .orderBy(desc(schema.maps.updatedAt))
    .limit(200);

  return NextResponse.json({
    maps: rows.map((row) => ({
      id: row.id,
      name: row.name,
      width: row.width,
      height: row.height,
      visibility: row.visibility,
      status: row.status,
      reviewNote: row.reviewNote,
      mine: userId ? row.ownerId === userId : false,
      data: row.data,
    })),
  });
}

export async function POST(request: Request) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'bad-json' }, { status: 400 });
  }
  const parsed = mapUploadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid-map' }, { status: 400 });
  }
  if (parsed.data.tilesB64.length < parsed.data.width * parsed.data.height) {
    return NextResponse.json({ error: 'tiles-length-mismatch' }, { status: 400 });
  }

  const [row] = await db()
    .insert(schema.maps)
    .values({
      ownerId: session.user.id,
      name: parsed.data.name,
      width: parsed.data.width,
      height: parsed.data.height,
      data: { tilesB64: parsed.data.tilesB64, units: parsed.data.units },
      visibility: 'private',
      status: 'approved',
    })
    .returning({ id: schema.maps.id });

  return NextResponse.json({ ok: true, id: row.id }, { status: 201 });
}
