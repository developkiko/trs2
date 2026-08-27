import { NextResponse } from 'next/server';
import { desc } from 'drizzle-orm';
import { db, schema } from '@/db';
import { requireAdmin } from '@/lib/admin';

export const runtime = 'nodejs';

export async function GET() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  const rows = await db()
    .select({
      id: schema.adminAudit.id,
      adminName: schema.adminAudit.adminName,
      action: schema.adminAudit.action,
      target: schema.adminAudit.target,
      meta: schema.adminAudit.meta,
      createdAt: schema.adminAudit.createdAt,
    })
    .from(schema.adminAudit)
    .orderBy(desc(schema.adminAudit.createdAt))
    .limit(200);

  return NextResponse.json({ entries: rows });
}
