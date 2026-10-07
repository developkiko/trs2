import { NextResponse } from 'next/server';
import { and, eq, ilike, ne, or, sql } from 'drizzle-orm';
import { db, isDbConfigured, schema } from '@/db';
import { auth } from '@/auth';
import { ensureSocialTables, getAvatar } from '@/lib/social';

export const runtime = 'nodejs';

/** Player search for adding friends: username prefix/substring match. */
export async function GET(request: Request) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  await ensureSocialTables();

  const q = new URL(request.url).searchParams.get('q')?.trim() ?? '';
  if (q.length < 2) return NextResponse.json({ users: [] });

  const rows = await db()
    .select({ id: schema.users.id, username: schema.users.username, displayName: schema.users.displayName, bannedAt: schema.users.bannedAt })
    .from(schema.users)
    .where(and(
      ilike(schema.users.username, `%${q}%`),
      ne(schema.users.id, session.user.id),
      // privacy: profiles hidden from search never appear here
      sql`coalesce(hide_from_search, false) = false`,
    ))
    .limit(10);

  const friendships = await db()
    .select()
    .from(schema.friendships)
    .where(or(eq(schema.friendships.requesterId, session.user.id), eq(schema.friendships.addresseeId, session.user.id)))
    .limit(500);

  const users = await Promise.all(
    rows
      .filter((row) => !row.bannedAt)
      .map(async (row) => {
        const pair = friendships.find(
          (candidate) =>
            (candidate.requesterId === session.user.id && candidate.addresseeId === row.id) ||
            (candidate.requesterId === row.id && candidate.addresseeId === session.user.id),
        );
        let state: 'none' | 'friend' | 'incoming' | 'outgoing' = 'none';
        if (pair) {
          state = pair.status === 'accepted' ? 'friend' : pair.requesterId === session.user.id ? 'outgoing' : 'incoming';
        }
        return {
          id: row.id,
          username: row.username,
          displayName: row.displayName,
          avatar: await getAvatar(row.id),
          state,
        };
      }),
  );

  return NextResponse.json({ users });
}
