import { NextResponse } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { db, schema } from '@/db';
import { recordAdminAction, requireAdmin } from '@/lib/admin';
import { ensureSupporterSchema } from '@/lib/supporters';
import { ensureSocialTables, getAvatar, setAvatar, ensureProfileColumns } from '@/lib/social';
import { hashPassword } from '@/auth';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

/** Full profile card for one user (same shape as the list rows + avatar). */
export async function GET(_request: Request, { params }: Params) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await params;
  await ensureSupporterSchema().catch(() => undefined);
  await ensureSocialTables().catch(() => undefined);

  const [row] = await db()
    .select({
      id: schema.users.id,
      username: schema.users.username,
      displayName: schema.users.displayName,
      role: schema.users.role,
      bannedAt: schema.users.bannedAt,
      supporterUntil: sql<string | null>`(select supporter_until from users u2 where u2.id = ${schema.users.id})`,
      balanceUsd: sql<number>`coalesce((select u2.balance_usd from users u2 where u2.id = ${schema.users.id}), 0)`,
      totalDonatedUsd: sql<number>`coalesce((select sum(d.amount_usd) from donations d where d.user_id = ${schema.users.id}), 0)`,
      telegram: sql<boolean>`${schema.users.telegramId} is not null`,
      createdAt: schema.users.createdAt,
      wins: schema.userStats.wins,
      losses: schema.userStats.losses,
      mapCount: sql<number>`(select count(*) from ${schema.maps} where ${schema.maps.ownerId} = ${schema.users.id})`,
    })
    .from(schema.users)
    .leftJoin(schema.userStats, eq(schema.userStats.userId, schema.users.id))
    .where(eq(schema.users.id, id))
    .limit(1);
  if (!row) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }
  return NextResponse.json({
    ...row,
    balanceUsd: Number(row.balanceUsd ?? 0),
    totalDonatedUsd: Number(row.totalDonatedUsd ?? 0),
    wins: row.wins ?? 0,
    losses: row.losses ?? 0,
    mapCount: Number(row.mapCount ?? 0),
    avatar: await getAvatar(id).catch(() => null),
    bans: await (async () => {
      try {
        await ensureProfileColumns();
        const bans = await db().execute<{ lobby_ban_until: string | null; chat_ban_until: string | null }>(sql`
          select lobby_ban_until::text as lobby_ban_until, chat_ban_until::text as chat_ban_until
          from users where id = ${id} limit 1
        `);
        return {
          lobbyBanUntil: bans.rows[0]?.lobby_ban_until ?? null,
          chatBanUntil: bans.rows[0]?.chat_ban_until ?? null,
        };
      } catch {
        return { lobbyBanUntil: null, chatBanUntil: null };
      }
    })(),
  });
}

const TEMP_PASSWORD_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';

function generateTempPassword(length = 10): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (const byte of bytes) out += TEMP_PASSWORD_ALPHABET[byte % TEMP_PASSWORD_ALPHABET.length];
  return out;
}

export async function PATCH(request: Request, { params }: Params) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await params;

  let body: {
    role?: string;
    banned?: boolean;
    accountType?: string;
    resetAvatar?: boolean;
    displayName?: string;
    lobbyBan?: { days: number } | 'forever' | null;
    chatBan?: { days: number } | 'forever' | null;
  } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!body) return NextResponse.json({ error: 'bad-json' }, { status: 400 });

  if (body.resetAvatar) {
    // users.avatar is a lazy raw-SQL column (see lib/social.ts) — not in the drizzle schema
    await ensureSocialTables();
    await setAvatar(id, null);
    const [user] = await db()
      .select({ username: schema.users.username })
      .from(schema.users)
      .where(eq(schema.users.id, id))
      .limit(1);
    if (!user) {
      return NextResponse.json({ error: 'not-found' }, { status: 404 });
    }
    await recordAdminAction(guard, 'user.avatar_reset', user.username, { userId: id });
    return NextResponse.json({ ok: true });
  }

  const patch: Record<string, unknown> = { updatedAt: new Date() };
  let action = '';
  if (typeof body.displayName === 'string') {
    patch.displayName = body.displayName.trim().slice(0, 32) || null;
    action = 'user.rename';
  }
  if (body.lobbyBan !== undefined) {
    // { days: number | 'forever' | null } — null lifts the ban
    await ensureProfileColumns();
    if (body.lobbyBan === null) {
      await db().execute(sql`update users set lobby_ban_until = null where id = ${id}`);
      action = action || 'user.lobby_ban';
    } else if (body.lobbyBan === 'forever') {
      await db().execute(sql`update users set lobby_ban_until = 'infinity'::timestamptz where id = ${id}`);
      action = 'user.lobby_ban';
    } else if (typeof body.lobbyBan.days === 'number' && body.lobbyBan.days > 0 && body.lobbyBan.days <= 3650) {
      await db().execute(sql`update users set lobby_ban_until = now() + make_interval(days => ${body.lobbyBan.days}) where id = ${id}`);
      action = 'user.lobby_ban';
    }
  }
  if (body.chatBan !== undefined) {
    // chat does not exist yet — the flag is stored now, enforcement lands with chat
    await ensureProfileColumns();
    if (body.chatBan === null) {
      await db().execute(sql`update users set chat_ban_until = null where id = ${id}`);
      action = action || 'user.chat_ban';
    } else if (body.chatBan === 'forever') {
      await db().execute(sql`update users set chat_ban_until = 'infinity'::timestamptz where id = ${id}`);
      action = 'user.chat_ban';
    } else if (typeof body.chatBan.days === 'number' && body.chatBan.days > 0 && body.chatBan.days <= 3650) {
      await db().execute(sql`update users set chat_ban_until = now() + make_interval(days => ${body.chatBan.days}) where id = ${id}`);
      action = 'user.chat_ban';
    }
  }
  if (body.accountType) {
    // unified account-type switching: normal | supporter | admin
    if (!['normal', 'supporter', 'admin'].includes(body.accountType)) {
      return NextResponse.json({ error: 'invalid-account-type' }, { status: 400 });
    }
    if (id === guard.userId && body.accountType !== 'admin') {
      return NextResponse.json({ error: 'cannot-demote-self' }, { status: 400 });
    }
    await ensureSupporterSchema();
    if (body.accountType === 'admin') {
      patch.role = 'admin';
      action = 'user.type_admin';
    } else {
      patch.role = 'user';
      if (body.accountType === 'normal') {
        await db().execute(sql`update users set supporter_until = null where id = ${id}`);
        action = 'user.type_normal';
      } else {
        // supporter: grant 30 days if not already active (existing time carries over)
        await db().execute(sql`
          update users
          set supporter_until = greatest(coalesce(supporter_until, now()), now()) + make_interval(days => 30)
          where id = ${id}
        `);
        action = 'user.type_supporter';
      }
    }
  } else {
    if (body.role === 'user' || body.role === 'admin') patch.role = body.role;
    if (typeof body.banned === 'boolean') patch.bannedAt = body.banned ? new Date() : null;

    if (patch.role !== undefined || patch.bannedAt !== undefined) {
      // guard: never demote or ban yourself
      if (id === guard.userId && (patch.role === 'user' || patch.bannedAt)) {
        return NextResponse.json({ error: 'cannot-modify-self' }, { status: 400 });
      }
      action = patch.role === 'admin' ? 'user.promote'
        : patch.role === 'user' ? 'user.demote'
        : patch.bannedAt ? 'user.ban'
        : 'user.unban';
    }
  }

  // lobby/chat bans via raw SQL don't touch the drizzle patch: when nothing
  // else was set, skip the empty update entirely
  if (Object.keys(patch).length === 1 && (body.lobbyBan !== undefined || body.chatBan !== undefined)) {
    const [user] = await db()
      .select({ username: schema.users.username })
      .from(schema.users)
      .where(eq(schema.users.id, id))
      .limit(1);
    if (!user) {
      return NextResponse.json({ error: 'not-found' }, { status: 404 });
    }
    await recordAdminAction(guard, action || 'user.lobby_ban', user.username, { userId: id });
    return NextResponse.json({ ok: true });
  }
  if (Object.keys(patch).length === 1) {
    return NextResponse.json({ error: 'nothing-to-update' }, { status: 400 });
  }

  const updated = await db()
    .update(schema.users)
    .set(patch)
    .where(eq(schema.users.id, id))
    .returning({ id: schema.users.id, username: schema.users.username, role: schema.users.role, bannedAt: schema.users.bannedAt });
  if (updated.length === 0) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }

  const user = updated[0];
  await recordAdminAction(guard, action, user.username, { userId: id });
  return NextResponse.json({ ok: true, user });
}

/** Reset a user's password to a one-time temp password (shown to the admin only). */
export async function POST(request: Request, { params }: Params) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  const { id } = await params;

  let body: { newPassword?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const custom = body?.newPassword;
  if (custom !== undefined && (typeof custom !== 'string' || custom.length < 8 || custom.length > 64)) {
    return NextResponse.json({ error: 'invalid-password' }, { status: 400 });
  }

  const tempPassword = custom ?? generateTempPassword();
  const updated = await db()
    .update(schema.users)
    .set({ passwordHash: await hashPassword(tempPassword), updatedAt: new Date() })
    .where(eq(schema.users.id, id))
    .returning({ id: schema.users.id, username: schema.users.username });
  if (updated.length === 0) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }

  await recordAdminAction(guard, 'user.password_reset', updated[0].username, { userId: id });
  return NextResponse.json({ ok: true, tempPassword });
}
