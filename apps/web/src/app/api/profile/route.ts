import { NextResponse } from 'next/server';
import { eq, sql, type SQL } from 'drizzle-orm';
import { db, isDbConfigured, schema } from '@/db';
import { auth } from '@/auth';
import { ensureProfileColumns, ensureSocialTables, getAvatar, isValidAvatarDataUrl, setAvatar } from '@/lib/social';
import { ensureSupporterSchema } from '@/lib/supporters';

export const runtime = 'nodejs';

export async function GET() {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const [user] = await db()
    .select({
      id: schema.users.id,
      username: schema.users.username,
      displayName: schema.users.displayName,
      role: schema.users.role,
      createdAt: schema.users.createdAt,
      telegramId: schema.users.telegramId,
      settings: schema.users.settings,
    })
    .from(schema.users)
    .where(eq(schema.users.id, session.user.id))
    .limit(1);
  if (!user) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }

  const [stats] = await db()
    .select()
    .from(schema.userStats)
    .where(eq(schema.userStats.userId, user.id))
    .limit(1);

  const mapCount = await db()
    .select({ id: schema.maps.id })
    .from(schema.maps)
    .where(eq(schema.maps.ownerId, user.id));

  let avatar: string | null = null;
  let profileExtra: Record<string, unknown> = {};
  try {
    await ensureSocialTables();
    avatar = await getAvatar(user.id);
    await ensureSupporterSchema();
    await ensureProfileColumns();
    const extra = await db().execute<{
      about: string; hide_from_search: boolean; profile_private: boolean;
      accent_color: string; invite_setting: string;
      lobby_ban_until: string | null; chat_ban_until: string | null;
    }>(sql`
      select about, hide_from_search, profile_private, accent_color, invite_setting,
             lobby_ban_until::text as lobby_ban_until, chat_ban_until::text as chat_ban_until
      from users where id = ${user.id} limit 1
    `);
    profileExtra = {
      about: extra.rows[0]?.about ?? '',
      hideFromSearch: Boolean(extra.rows[0]?.hide_from_search),
      profilePrivate: Boolean(extra.rows[0]?.profile_private),
      accentColor: extra.rows[0]?.accent_color ?? '',
      inviteSetting: extra.rows[0]?.invite_setting ?? 'all',
      lobbyBanUntil: extra.rows[0]?.lobby_ban_until ?? null,
      chatBanUntil: extra.rows[0]?.chat_ban_until ?? null,
    };
  } catch {
    // social schema not ready — profile still works without the extras
  }

  return NextResponse.json({
    user: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      createdAt: user.createdAt,
      avatar,
      telegram: user.telegramId ? { id: Number(user.telegramId), username: null } : null,
    },
    settings: user.settings ?? {},
    stats: stats ?? { wins: 0, losses: 0, finished: 0 },
    mapCount: mapCount.length,
    ...profileExtra,
  });
}

/** Upload/replace the profile avatar (client-side resized data URL ≤ ~80 KB). */
export async function POST(request: Request) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let body: { avatar?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!isValidAvatarDataUrl(body?.avatar)) {
    return NextResponse.json({ error: 'invalid-avatar' }, { status: 400 });
  }

  await ensureSocialTables();
  await setAvatar(session.user.id, body!.avatar);
  return NextResponse.json({ ok: true });
}

/** Remove the profile avatar. */
export async function DELETE() {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  await ensureSocialTables();
  await setAvatar(session.user.id, null);
  return NextResponse.json({ ok: true });
}

/** Update profile text/privacy/accent/invite settings. */
export async function PATCH(request: Request) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let body: {
    about?: string;
    hideFromSearch?: boolean;
    profilePrivate?: boolean;
    accentColor?: string;
    inviteSetting?: string;
  } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!body) return NextResponse.json({ error: 'bad-json' }, { status: 400 });

  await ensureProfileColumns();

  const sets: SQL[] = [];
  if (typeof body.about === 'string') {
    const about = body.about.trim().slice(0, 200);
    sets.push(sql`about = ${about}`);
  }
  if (typeof body.hideFromSearch === 'boolean') sets.push(sql`hide_from_search = ${body.hideFromSearch}`);
  if (typeof body.profilePrivate === 'boolean') sets.push(sql`profile_private = ${body.profilePrivate}`);
  if (typeof body.inviteSetting === 'string' && ['all', 'friends', 'nobody'].includes(body.inviteSetting)) {
    sets.push(sql`invite_setting = ${body.inviteSetting}`);
  }
  if (typeof body.accentColor === 'string') {
    // accent gradient is a supporter perk: validate color shape + active supporter status
    const colorOk = /^#[0-9a-fA-F]{6}$/.test(body.accentColor) || body.accentColor === '';
    if (!colorOk) return NextResponse.json({ error: 'invalid-color' }, { status: 400 });
    const supporter = await db().execute<{ until: string | null }>(sql`
      select supporter_until as until from users where id = ${session.user.id} limit 1
    `);
    const active = supporter.rows[0]?.until && new Date(supporter.rows[0].until as string) > new Date();
    if (!active) return NextResponse.json({ error: 'supporter-only' }, { status: 403 });
    sets.push(sql`accent_color = ${body.accentColor}`);
  }

  if (sets.length === 0) return NextResponse.json({ error: 'nothing-to-update' }, { status: 400 });
  sets.push(sql`updated_at = now()`);
  await db().execute(sql`update users set ${sql.join(sets, sql`, `)} where id = ${session.user.id}`);
  return NextResponse.json({ ok: true });
}
