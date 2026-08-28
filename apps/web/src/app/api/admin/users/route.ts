import { NextResponse } from 'next/server';
import { desc, eq, ilike, sql } from 'drizzle-orm';
import { db, schema } from '@/db';
import { requireAdmin } from '@/lib/admin';
import { ensureSupporterSchema } from '@/lib/supporters';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  const q = new URL(request.url).searchParams.get('q')?.trim() ?? '';
  await ensureSupporterSchema().catch(() => undefined);

  const rows = await db()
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
    .where(q ? ilike(schema.users.username, `%${q}%`) : undefined)
    .orderBy(desc(schema.users.createdAt))
    .limit(500);

  return NextResponse.json({
    users: rows.map((row) => ({
      ...row,
      balanceUsd: Number(row.balanceUsd ?? 0),
      totalDonatedUsd: Number(row.totalDonatedUsd ?? 0),
      wins: row.wins ?? 0,
      losses: row.losses ?? 0,
      mapCount: Number(row.mapCount ?? 0),
    })),
  });
}
