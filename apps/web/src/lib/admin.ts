import { sql } from 'drizzle-orm';
import { auth } from '@/auth';
import { db, isDbConfigured, schema } from '@/db';

export type AdminCheck =
  | { ok: true; userId: string; username: string }
  | { ok: false; status: number; error: string };

export async function requireAdmin(): Promise<AdminCheck> {
  if (!isDbConfigured()) {
    return { ok: false, status: 503, error: 'db-unavailable' };
  }
  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, status: 401, error: 'unauthorized' };
  }
  if (session.user.role !== 'admin') {
    return { ok: false, status: 403, error: 'forbidden' };
  }
  return { ok: true, userId: session.user.id, username: session.user.name ?? '' };
}

/**
 * Append-only audit of admin mutations. The admin_audit table is created
 * lazily (CREATE TABLE IF NOT EXISTS) so the feature works without a
 * migration step on the production database; drizzle schema.ts mirrors it
 * for typed reads. Audit failures never break the admin action itself.
 */
let auditTableReady = false;

export async function recordAdminAction(
  admin: { userId: string; username: string },
  action: string,
  target = '',
  meta: Record<string, unknown> = {},
): Promise<void> {
  try {
    const database = db();
    if (!auditTableReady) {
      await database.execute(sql`
        create table if not exists admin_audit (
          id uuid primary key default gen_random_uuid(),
          admin_id uuid references users(id) on delete set null,
          admin_name varchar(32) not null,
          action varchar(40) not null,
          target varchar(96) not null default '',
          meta jsonb not null default '{}'::jsonb,
          created_at timestamptz not null default now()
        )
      `);
      await database.execute(sql`create index if not exists admin_audit_created_idx on admin_audit (created_at)`);
      auditTableReady = true;
    }
    await database.insert(schema.adminAudit).values({
      adminId: admin.userId,
      adminName: admin.username,
      action,
      target: target.slice(0, 96),
      meta,
    });
  } catch {
    // audit is best-effort
  }
}

let mapReviewColumnsReady = false;

/** Lazy `maps.status/review_note/reviewed_at` — moderation state of cloud maps. */
export async function ensureMapReviewColumns(): Promise<void> {
  if (mapReviewColumnsReady || !isDbConfigured()) return;
  await db().execute(sql`alter table maps add column if not exists status varchar(16) not null default 'approved'`);
  await db().execute(sql`alter table maps add column if not exists review_note text`);
  await db().execute(sql`alter table maps add column if not exists reviewed_at timestamptz`);
  mapReviewColumnsReady = true;
}
