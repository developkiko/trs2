import { NextResponse } from 'next/server';
import { count, gte, sql } from 'drizzle-orm';
import { db, schema } from '@/db';
import { requireAdmin } from '@/lib/admin';

export const runtime = 'nodejs';

export async function GET() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [users] = await db().select({ value: count() }).from(schema.users);
  const [usersToday] = await db()
    .select({ value: count() })
    .from(schema.users)
    .where(gte(schema.users.createdAt, dayAgo));
  const [banned] = await db()
    .select({ value: count() })
    .from(schema.users)
    .where(sql`${schema.users.bannedAt} is not null`);
  const [mapsPublic] = await db()
    .select({ value: count() })
    .from(schema.maps)
    .where(sql`${schema.maps.visibility} = 'public'`);
  const [mapsPrivate] = await db()
    .select({ value: count() })
    .from(schema.maps)
    .where(sql`${schema.maps.visibility} = 'private'`);
  const [mapsOfficial] = await db()
    .select({ value: count() })
    .from(schema.maps)
    .where(sql`${schema.maps.visibility} = 'official'`);
  const [mapsToday] = await db()
    .select({ value: count() })
    .from(schema.maps)
    .where(gte(schema.maps.createdAt, dayAgo));
  const [matchesRunning] = await db()
    .select({ value: count() })
    .from(schema.matches)
    .where(sql`${schema.matches.status} = 'running'`);
  const [matchesFinished] = await db()
    .select({ value: count() })
    .from(schema.matches)
    .where(sql`${schema.matches.status} = 'finished'`);
  const [matchesToday] = await db()
    .select({ value: count() })
    .from(schema.matches)
    .where(gte(schema.matches.startedAt, dayAgo));

  return NextResponse.json({
    users: users?.value ?? 0,
    usersToday: usersToday?.value ?? 0,
    banned: banned?.value ?? 0,
    maps: {
      public: mapsPublic?.value ?? 0,
      private: mapsPrivate?.value ?? 0,
      official: mapsOfficial?.value ?? 0,
      today: mapsToday?.value ?? 0,
    },
    matches: {
      running: matchesRunning?.value ?? 0,
      finished: matchesFinished?.value ?? 0,
      today: matchesToday?.value ?? 0,
    },
  });
}
