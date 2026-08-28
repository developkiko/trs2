import { eq, sql } from 'drizzle-orm';
import { db, isDbConfigured, schema } from '@/db';

/**
 * Site-wide runtime settings stored in Postgres (no migration step: the
 * table is created lazily, same pattern as admin_audit/friendships).
 * These are runtime kill-switches — unlike env vars they can be flipped
 * from the admin panel without a redeploy.
 */
let siteSettingsReady = false;

async function ensureSiteSettings(): Promise<void> {
  if (siteSettingsReady || !isDbConfigured()) return;
  await db().execute(sql`create table if not exists site_settings (
    key varchar(64) primary key,
    value jsonb not null,
    updated_at timestamptz not null default now()
  )`);
  siteSettingsReady = true;
}

export async function getSiteSetting<T>(key: string, fallback: T): Promise<T> {
  if (!isDbConfigured()) return fallback;
  try {
    await ensureSiteSettings();
    const [row] = await db()
      .select({ value: schema.siteSettings.value })
      .from(schema.siteSettings)
      .where(eq(schema.siteSettings.key, key))
      .limit(1);
    return (row?.value as T | undefined) ?? fallback;
  } catch {
    return fallback;
  }
}

export async function setSiteSetting(key: string, value: unknown): Promise<void> {
  await ensureSiteSettings();
  await db()
    .insert(schema.siteSettings)
    .values({ key, value: value as object })
    .onConflictDoUpdate({
      target: schema.siteSettings.key,
      set: { value: value as object, updatedAt: new Date() },
    });
}
