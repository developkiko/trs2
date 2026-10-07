import { NextResponse } from 'next/server';
import { count, desc } from 'drizzle-orm';
import { db, schema } from '@/db';
import { requireAdmin } from '@/lib/admin';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  const params = new URL(request.url).searchParams;
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const limit = Math.max(1, Math.min(100, Number(params.get('limit') ?? 25) || 25));
  const [{ value: total }] = await db().select({ value: count() }).from(schema.adminAudit);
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
    .limit(limit)
    .offset((page - 1) * limit);

  return NextResponse.json({ entries: rows, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
}
