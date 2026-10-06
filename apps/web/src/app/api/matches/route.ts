import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { db, isDbConfigured, schema } from '@/db';

export const runtime = 'nodejs';

/**
 * Record a finished HOTSEAT match (fired once by the client when the local
 * engine reports victory). Online matches are recorded server-side by the
 * realtime worker via /api/matches/report — clients never report those.
 */
export async function POST(request: Request) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  let body: {
    mapName?: string;
    mapId?: string | null;
    winnerTeam?: number | null;
    players?: string[];
  } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!body) return NextResponse.json({ error: 'bad-json' }, { status: 400 });

  const players = Array.isArray(body.players)
    ? body.players.filter((name): name is string => typeof name === 'string').map((name) => name.slice(0, 32)).slice(0, 6)
    : [];
  if (players.length < 2) return NextResponse.json({ error: 'need-players' }, { status: 400 });

  const winnerTeam = typeof body.winnerTeam === 'number' && Number.isFinite(body.winnerTeam) ? Math.trunc(body.winnerTeam) : null;
  const mapName = typeof body.mapName === 'string' ? body.mapName.slice(0, 60) : null;
  // cloud maps are identified by their uuid (matches.mapId FK); official maps stay null
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const mapId = typeof body.mapId === 'string' && UUID_RE.test(body.mapId) ? body.mapId : null;

  // attach the reporter when logged in (informational; hotseat has no per-seat accounts)
  const session = await auth().catch(() => null);

  await db().insert(schema.matches).values({
    mode: 'hotseat',
    status: 'finished',
    mapId,
    players: players.map((name, index) => ({ name, faction: index, uid: index === 0 && session?.user?.id ? session.user.id : null })),
    winnerTeam,
    finishedAt: new Date(),
  });

  return NextResponse.json({ ok: true });
}
