import { NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { db, isDbConfigured } from '@/db';
import { auth } from '@/auth';
import { ensureProfileColumns, ensureSocialTables, isUserId } from '@/lib/social';

export const runtime = 'nodejs';

const TTL_MINUTES = 15;

async function ensureInvites(): Promise<void> {
  await db().execute(sql`
    create table if not exists lobby_invites (
      id uuid primary key default gen_random_uuid(),
      match_id varchar(64) not null,
      lobby_name varchar(60) not null,
      map_name varchar(60) not null,
      from_user_id uuid not null references users(id) on delete cascade,
      from_name varchar(32) not null,
      to_user_id uuid not null references users(id) on delete cascade,
      created_at timestamptz not null default now()
    )
  `);
  await db().execute(sql`create index if not exists lobby_invites_to_idx on lobby_invites (to_user_id, created_at)`);
}

/** Send a lobby invite to selected friends (host → invited players). */
export async function POST(request: Request) {
  if (!isDbConfigured()) return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  let body: { matchId?: string; lobbyName?: string; mapName?: string; toUserIds?: string[] } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const matchId = typeof body?.matchId === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(body.matchId) ? body.matchId : null;
  const lobbyName = typeof body?.lobbyName === 'string' && body.lobbyName.trim() ? body.lobbyName.trim().slice(0, 60) : null;
  const mapName = typeof body?.mapName === 'string' ? body.mapName.trim().slice(0, 60) : '';
  const targets = Array.isArray(body?.toUserIds) ? body.toUserIds.filter(isUserId).slice(0, 3) : [];
  if (!matchId || !lobbyName || targets.length === 0) {
    return NextResponse.json({ error: 'bad-request' }, { status: 400 });
  }

  await ensureInvites();
  await ensureProfileColumns();

  // honor each target's "who can invite me" setting
  const allowed: string[] = [];
  for (const target of targets) {
    if (target === session.user.id) continue;
    const rows = await db().execute<{ invite_setting: string }>(sql`
      select invite_setting from users where id = ${target} limit 1
    `);
    const setting = rows.rows[0]?.invite_setting ?? 'all';
    if (setting === 'nobody') continue;
    if (setting === 'friends') {
      const friend = await db().execute<{ id: string }>(sql`
        select id from friendships
        where status = 'accepted'
          and ((requester_id = ${session.user.id} and addressee_id = ${target})
            or (requester_id = ${target} and addressee_id = ${session.user.id}))
        limit 1
      `);
      if (friend.rows.length === 0) continue;
    }
    allowed.push(target);
  }

  if (allowed.length === 0) return NextResponse.json({ ok: true, sent: 0, skipped: targets.length });

  for (const target of allowed) {
    await db().execute(sql`
      insert into lobby_invites (match_id, lobby_name, map_name, from_user_id, from_name, to_user_id)
      values (${matchId}, ${lobbyName}, ${mapName}, ${session.user.id}, ${session.user.name ?? ''}, ${target})
    `);
  }
  return NextResponse.json({ ok: true, sent: allowed.length, skipped: targets.length - allowed.length });
}

/** My pending invites (last 15 minutes). */
export async function GET() {
  if (!isDbConfigured()) return NextResponse.json({ invites: [] });
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ invites: [] });
  await ensureInvites();
  const rows = await db().execute<{
    id: string; match_id: string; lobby_name: string; map_name: string; from_name: string; created_at: string;
  }>(sql`
    select id, match_id, lobby_name, map_name, from_name, created_at
    from lobby_invites
    where to_user_id = ${session.user.id}
      and created_at > now() - interval '${sql.raw(String(TTL_MINUTES))} minutes'
    order by created_at desc
    limit 5
  `);
  return NextResponse.json({
    invites: rows.rows.map((row) => ({
      id: row.id,
      matchId: row.match_id,
      lobbyName: row.lobby_name,
      mapName: row.map_name,
      fromName: row.from_name,
      createdAt: new Date(row.created_at).toISOString(),
    })),
  });
}

/** Dismiss an invite. */
export async function DELETE(request: Request) {
  if (!isDbConfigured()) return NextResponse.json({ ok: true });
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const id = new URL(request.url).searchParams.get('id');
  if (!isUserId(id ?? '')) return NextResponse.json({ error: 'bad-request' }, { status: 400 });
  await ensureInvites();
  await db().execute(sql`delete from lobby_invites where id = ${id} and to_user_id = ${session.user.id}`);
  return NextResponse.json({ ok: true });
}
