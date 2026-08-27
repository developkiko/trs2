import { NextResponse } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { db, isDbConfigured, schema } from '@/db';

export const runtime = 'nodejs';

/**
 * Server-to-server match result report from the realtime worker (mode
 * 'online'). Authenticated with HMAC-SHA256 over the raw body using the
 * shared secret (worker REALTIME_SECRET === web AUTH_SECRET).
 */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const secret = process.env.AUTH_SECRET;
  if (!secret) return NextResponse.json({ error: 'not-configured' }, { status: 503 });

  const raw = await request.text();
  const signature = (request.headers.get('x-trs-signature') ?? '').toLowerCase();

  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw));
  const expected = Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, '0')).join('');
  if (!signature || !timingSafeEqual(signature, expected)) {
    return NextResponse.json({ error: 'bad-signature' }, { status: 401 });
  }

  let body: {
    matchId?: string;
    mapId?: string | null;
    winnerTeam?: number | null;
    players?: Array<{ uid?: string | null; name?: string; faction?: number }>;
  } | null = null;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  if (!body) return NextResponse.json({ error: 'bad-json' }, { status: 400 });

  const players = Array.isArray(body.players)
    ? body.players
        .map((player) => ({
          uid: typeof player.uid === 'string' && UUID_RE.test(player.uid) ? player.uid : null,
          name: typeof player.name === 'string' ? player.name.slice(0, 32) : '?',
          faction: typeof player.faction === 'number' ? Math.trunc(player.faction) : -1,
        }))
        .slice(0, 6)
    : [];
  if (players.length < 2) return NextResponse.json({ error: 'need-players' }, { status: 400 });

  const winnerTeam = typeof body.winnerTeam === 'number' && Number.isFinite(body.winnerTeam) ? Math.trunc(body.winnerTeam) : null;
  const winnerUids = winnerTeam !== null ? players.filter((player) => player.faction === winnerTeam && player.uid).map((player) => player.uid!) : [];
  const loserUids = players.filter((player) => player.uid && !winnerUids.includes(player.uid)).map((player) => player.uid!);

  await db().insert(schema.matches).values({
    id: typeof body.matchId === 'string' && UUID_RE.test(body.matchId) ? body.matchId : undefined,
    mode: 'online',
    status: 'finished',
    players,
    winnerTeam,
    finishedAt: new Date(),
  });

  // best-effort W/L bookkeeping
  for (const uid of winnerUids) {
    await db()
      .insert(schema.userStats)
      .values({ userId: uid, wins: 1, finished: 1 })
      .onConflictDoUpdate({
        target: schema.userStats.userId,
        set: { wins: sql`${schema.userStats.wins} + 1`, finished: sql`${schema.userStats.finished} + 1`, updatedAt: new Date() },
      });
  }
  for (const uid of loserUids) {
    await db()
      .insert(schema.userStats)
      .values({ userId: uid, losses: 1, finished: 1 })
      .onConflictDoUpdate({
        target: schema.userStats.userId,
        set: { losses: sql`${schema.userStats.losses} + 1`, finished: sql`${schema.userStats.finished} + 1`, updatedAt: new Date() },
      });
  }

  // mark the map as played (official s-maps have no DB row — ignore misses)
  if (typeof body.mapId === 'string' && UUID_RE.test(body.mapId)) {
    try {
      await db()
        .update(schema.maps)
        .set({ playsCount: sql`${schema.maps.playsCount} + 1` })
        .where(eq(schema.maps.id, body.mapId));
    } catch {
      // plays count is best-effort
    }
  }

  return NextResponse.json({ ok: true });
}
