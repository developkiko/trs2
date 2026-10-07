import { sql } from 'drizzle-orm';
import { db, isDbConfigured } from '@/db';

/**
 * Social-schema bootstrap that needs no migration step: the friendships
 * table and the users.avatar column are created lazily on first social API
 * call. users.avatar is intentionally NOT in drizzle schema.ts so that
 * full-row selects elsewhere (auth) never reference a possibly-missing
 * column; avatar reads/writes go through the raw-SQL helpers below.
 */
let socialTablesReady = false;

export async function ensureSocialTables(): Promise<void> {
  if (socialTablesReady || !isDbConfigured()) return;
  await db().execute(sql`
    create table if not exists friendships (
      id uuid primary key default gen_random_uuid(),
      requester_id uuid not null references users(id) on delete cascade,
      addressee_id uuid not null references users(id) on delete cascade,
      status varchar(16) not null default 'pending',
      created_at timestamptz not null default now(),
      responded_at timestamptz,
      unique (requester_id, addressee_id)
    )
  `);
  await db().execute(sql`create index if not exists friendships_addressee_idx on friendships (addressee_id)`);
  await db().execute(sql`alter table users add column if not exists avatar text`);
  socialTablesReady = true;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUserId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

export async function getAvatar(userId: string): Promise<string | null> {
  const result = await db().execute<{ avatar: string | null }>(sql`select avatar from users where id = ${userId} limit 1`);
  return result.rows[0]?.avatar ?? null;
}

export async function setAvatar(userId: string, dataUrl: string | null): Promise<void> {
  await db().execute(sql`update users set avatar = ${dataUrl}, updated_at = now() where id = ${userId}`);
}

/** data:image/(png|jpeg|webp);base64,... under ~110 KB of base64 text. */
const AVATAR_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

export function isValidAvatarDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 110_000 && AVATAR_RE.test(value);
}

/** Profile/social columns beyond the core users table (lazy, no migrations). */
export async function ensureProfileColumns(): Promise<void> {
  await ensureSocialTables();
  await db().execute(sql`alter table users add column if not exists about varchar(200) not null default ''`);
  await db().execute(sql`alter table users add column if not exists hide_from_search boolean not null default false`);
  await db().execute(sql`alter table users add column if not exists profile_private boolean not null default false`);
  await db().execute(sql`alter table users add column if not exists accent_color varchar(16) not null default ''`);
  await db().execute(sql`alter table users add column if not exists invite_setting varchar(8) not null default 'all'`);
  await db().execute(sql`alter table users add column if not exists lobby_ban_until timestamptz`);
  await db().execute(sql`alter table users add column if not exists chat_ban_until timestamptz`);
}

export interface PublicProfile {
  id: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  about: string | null;
  accentColor: string | null;
  supporterUntil: string | null;
  wins: number;
  losses: number;
  registeredAt: string;
  private: boolean;
}

/** Public profile respecting the privacy toggle: private → nick + avatar only. */
export async function getPublicProfile(userId: string, viewerIsSelfOrAdmin: boolean): Promise<PublicProfile | null> {
  await ensureProfileColumns();
  const result = await db().execute<{
    username: string; display_name: string | null; avatar: string | null; about: string | null;
    accent_color: string | null; supporter_until: string | null; profile_private: boolean;
    created_at: string; wins: number | null; losses: number | null;
  }>(sql`
    select u.username, u.display_name, u.created_at, u.supporter_until, u.about,
           u.accent_color, u.profile_private,
           coalesce((select avatar from users a where a.id = u.id), null) as avatar,
           coalesce((select wins from user_stats s where s.user_id = u.id), 0) as wins,
           coalesce((select losses from user_stats s where s.user_id = u.id), 0) as losses
    from users u where u.id = ${userId} limit 1
  `);
  const row = result.rows[0];
  if (!row) return null;
  const priv = Boolean(row.profile_private) && !viewerIsSelfOrAdmin;
  return {
    id: userId,
    username: row.username,
    displayName: priv ? null : row.display_name,
    avatar: row.avatar,
    about: priv ? null : row.about,
    accentColor: priv ? null : row.accent_color,
    supporterUntil: priv ? null : row.supporter_until,
    wins: priv ? 0 : Number(row.wins ?? 0),
    losses: priv ? 0 : Number(row.losses ?? 0),
    registeredAt: priv ? '' : new Date(row.created_at).toISOString(),
    private: priv,
  };
}
