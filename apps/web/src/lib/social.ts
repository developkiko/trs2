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
