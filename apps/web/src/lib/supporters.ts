import { desc, eq, sql } from 'drizzle-orm';
import { db, isDbConfigured, schema } from '@/db';

/**
 * Supporter ("поддержавший") system. A donation grants supporter status for
 * a fixed number of days (SUPPORT_RATE_USD per 30 days is the guideline);
 * the status expires by date comparison — no cron needed. Advantages are
 * cosmetic-only by design (no gameplay balance impact).
 *
 * Schema is created lazily (no migration step). users.supporter_until is
 * intentionally NOT in drizzle schema.ts (auth does full-row selects);
 * access it through the raw-SQL helpers below.
 */

/** Guideline rate shown in the UI: $10 ≈ 30 days of supporter status. */
export const SUPPORT_RATE_USD = 10;
export const SUPPORT_DAYS_PER_RATE = 30;

let supporterSchemaReady = false;

export async function ensureSupporterSchema(): Promise<void> {
  if (supporterSchemaReady || !isDbConfigured()) return;
  await db().execute(sql`create table if not exists donations (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references users(id) on delete cascade,
    amount_usd numeric(10, 2) not null,
    grants_days integer not null default 30,
    /** manual | buymeacoffee | boosty | ... */
    source varchar(32) not null default 'manual',
    note varchar(160) not null default '',
    created_at timestamptz not null default now()
  )`);
  await db().execute(sql`create index if not exists donations_user_idx on donations (user_id)`);
  await db().execute(sql`alter table users add column if not exists supporter_until timestamptz`);
  await db().execute(sql`alter table users add column if not exists balance_usd numeric(10, 2) not null default 0`);
  supporterSchemaReady = true;
}

export interface Donation {
  id: string;
  amountUsd: number;
  grantsDays: number;
  source: string;
  note: string;
  createdAt: string;
}

export interface SupporterStatus {
  /** null = never donated; expired status also returns the past date */
  supporterUntil: string | null;
  active: boolean;
  daysLeft: number;
  history: Donation[];
}

export async function getSupporterStatus(userId: string): Promise<SupporterStatus> {
  await ensureSupporterSchema();
  const result = await db().execute<{ supporter_until: string | null }>(
    sql`select supporter_until from users where id = ${userId} limit 1`,
  );
  const untilRaw = result.rows[0]?.supporter_until ?? null;
  const supporterUntil = untilRaw ? new Date(untilRaw).toISOString() : null;
  const daysLeft = supporterUntil
    ? Math.max(0, Math.ceil((new Date(supporterUntil).getTime() - Date.now()) / 86_400_000))
    : 0;

  const rows = await db()
    .select({
      id: schema.donations.id,
      amountUsd: schema.donations.amountUsd,
      grantsDays: schema.donations.grantsDays,
      source: schema.donations.source,
      note: schema.donations.note,
      createdAt: schema.donations.createdAt,
    })
    .from(schema.donations)
    .where(eq(schema.donations.userId, userId))
    .orderBy(desc(schema.donations.createdAt))
    .limit(100);

  return {
    supporterUntil,
    active: daysLeft > 0,
    daysLeft,
    history: rows.map((row) => ({
      id: row.id,
      amountUsd: Number(row.amountUsd),
      grantsDays: row.grantsDays,
      source: row.source,
      note: row.note,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

/**
 * Record a donation and extend the supporter window:
 * new_until = max(now, current supporter_until) + grants_days.
 */
export async function addDonation(
  userId: string,
  amountUsd: number,
  grantsDays: number,
  source = 'manual',
  note = '',
): Promise<void> {
  await ensureSupporterSchema();
  await db().insert(schema.donations).values({
    userId,
    amountUsd: amountUsd.toFixed(2),
    grantsDays,
    source,
    note,
  });
  await db().execute(sql`
    update users
    set supporter_until = greatest(coalesce(supporter_until, now()), now()) + make_interval(days => ${grantsDays})
    where id = ${userId}
  `);
}

/** Donation links shown on the Support screen; empty url = coming soon. */
export const DONATE_LINKS: Array<{ platform: string; url: string | null; note?: string }> = [
  { platform: 'BuyMeACoffee', url: null, note: 'скоро' },
  { platform: 'Boosty', url: null, note: 'скоро' },
  { platform: 'Patreon', url: null, note: 'скоро' },
];

/** Internal wallet balance (USD). Admin-managed for now; payment webhooks later. */
export async function getBalance(userId: string): Promise<number> {
  await ensureSupporterSchema();
  const result = await db().execute<{ balance_usd: string | number | null }>(
    sql`select balance_usd from users where id = ${userId} limit 1`,
  );
  const raw = result.rows[0]?.balance_usd;
  return raw === null || raw === undefined ? 0 : Number(raw);
}

/** Apply a signed delta to the balance (admin credit/debit). */
export async function adjustBalance(userId: string, deltaUsd: number): Promise<number> {
  await ensureSupporterSchema();
  const result = await db().execute<{ balance_usd: string | number }>(
    sql`update users set balance_usd = coalesce(balance_usd, 0) + ${deltaUsd}, updated_at = now() where id = ${userId} returning balance_usd`,
  );
  return Number(result.rows[0]?.balance_usd ?? 0);
}
