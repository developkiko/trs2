import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { requireAdmin } from '@/lib/admin';

export const runtime = 'nodejs';

export async function GET() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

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
    .limit(200);

  return NextResponse.json({ matches: rows });
}
