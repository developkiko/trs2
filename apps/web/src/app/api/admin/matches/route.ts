import { NextResponse } from 'next/server';
import { count, desc, eq, sql } from 'drizzle-orm';
import { db, schema } from '@/db';
import { requireAdmin } from '@/lib/admin';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  const params = new URL(request.url).searchParams;
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const limit = Math.max(1, Math.min(100, Number(params.get('limit') ?? 25) || 25));
  const [{ value: total }] = await db().select({ value: count() }).from(schema.matches);
  const rows = await db()
    .select({
      id: schema.matches.id,
      mode: schema.matches.mode,
      status: schema.matches.status,
      players: schema.matches.players,
      winnerTeam: schema.matches.winnerTeam,
      startedAt: schema.matches.startedAt,
      finishedAt: schema.matches.finishedAt,
      mapName: schema.maps.name,
    })
    .from(schema.matches)
    .leftJoin(schema.maps, eq(schema.maps.id, schema.matches.mapId))
    .orderBy(desc(schema.matches.startedAt))
    .limit(limit)
    .offset((page - 1) * limit);

  return NextResponse.json({ matches: rows, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
}
