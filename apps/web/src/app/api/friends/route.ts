import { NextResponse } from 'next/server';
import { and, eq, or, sql } from 'drizzle-orm';
import { db, isDbConfigured, schema } from '@/db';
import { auth } from '@/auth';
import { ensureSocialTables } from '@/lib/social';

export const runtime = 'nodejs';

async function requireSession() {
  if (!isDbConfigured()) return { error: 'db-unavailable' as const, status: 503 };
  const session = await auth();
  if (!session?.user?.id) return { error: 'unauthorized' as const, status: 401 };
  return { userId: session.user.id };
}

/** Friend/requests view for the profile screen. */
export async function GET() {
  const guard = await requireSession();
  if ('error' in guard) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  await ensureSocialTables();

  const rows = await db()
    .select({
      id: schema.friendships.id,
      status: schema.friendships.status,
      requesterId: schema.friendships.requesterId,
      addresseeId: schema.friendships.addresseeId,
      createdAt: schema.friendships.createdAt,
    })
    .from(schema.friendships)
    .where(or(eq(schema.friendships.requesterId, guard.userId), eq(schema.friendships.addresseeId, guard.userId)))
    .limit(500);

  const otherIds = [...new Set(rows.map((row) => (row.requesterId === guard.userId ? row.addresseeId : row.requesterId)))];
  const people = otherIds.length
    ? await db()
        .select({ id: schema.users.id, username: schema.users.username, displayName: schema.users.displayName })
        .from(schema.users)
        .where(or(...otherIds.map((id) => eq(schema.users.id, id))))
    : [];
  const avatarRows = otherIds.length
    ? await db().execute(
        sql`select id, avatar from users where id in (${sql.join(otherIds.map((id) => sql`${id}::uuid`), sql`, `)})`,
      )
    : { rows: [] as Array<{ id: string; avatar: string | null }> };
  const avatarMap = new Map<string, string | null>(
    (avatarRows.rows as Array<{ id: string; avatar: string | null }>).map((row) => [row.id, row.avatar]),
  );
  const peopleById = new Map(people.map((person) => [person.id, person]));

  const view = (otherId: string) => {
    const person = peopleById.get(otherId);
    return {
      id: otherId,
      username: person?.username ?? '?',
      displayName: person?.displayName ?? null,
      avatar: avatarMap.get(otherId) ?? null,
    };
  };

  const friends = rows
    .filter((row) => row.status === 'accepted')
    .map((row) => ({ requestId: row.id, ...view(row.requesterId === guard.userId ? row.addresseeId : row.requesterId), since: row.createdAt }));
  const incoming = rows
    .filter((row) => row.status === 'pending' && row.addresseeId === guard.userId)
    .map((row) => ({ requestId: row.id, user: view(row.requesterId), createdAt: row.createdAt }));
  const outgoing = rows
    .filter((row) => row.status === 'pending' && row.requesterId === guard.userId)
    .map((row) => ({ requestId: row.id, user: view(row.addresseeId), createdAt: row.createdAt }));

  return NextResponse.json({ friends, incoming, outgoing });
}

/** Send a friend request by username. A reverse pending request auto-accepts. */
export async function POST(request: Request) {
  const guard = await requireSession();
  if ('error' in guard) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  await ensureSocialTables();

  let body: { username?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const username = String(body?.username ?? '').trim().toLowerCase();
  if (!username) return NextResponse.json({ error: 'need-username' }, { status: 400 });

  const [target] = await db()
    .select({ id: schema.users.id, username: schema.users.username })
    .from(schema.users)
    .where(eq(schema.users.username, username))
    .limit(1);
  if (!target) return NextResponse.json({ error: 'not-found' }, { status: 404 });
  if (target.id === guard.userId) return NextResponse.json({ error: 'self' }, { status: 400 });

  const existing = await db()
    .select()
    .from(schema.friendships)
    .where(or(eq(schema.friendships.requesterId, guard.userId), eq(schema.friendships.addresseeId, guard.userId)))
    .limit(50);
  const pair = existing.find(
    (row) =>
      (row.requesterId === guard.userId && row.addresseeId === target.id) ||
      (row.requesterId === target.id && row.addresseeId === guard.userId),
  );

  if (pair) {
    if (pair.status === 'accepted') return NextResponse.json({ error: 'already-friends' }, { status: 409 });
    // reverse request: accept it instead of creating a mirror row
    if (pair.requesterId === target.id) {
      await db()
        .update(schema.friendships)
        .set({ status: 'accepted', respondedAt: new Date() })
        .where(eq(schema.friendships.id, pair.id));
      return NextResponse.json({ ok: true, accepted: true });
    }
    return NextResponse.json({ error: 'already-requested' }, { status: 409 });
  }

  await db().insert(schema.friendships).values({ requesterId: guard.userId, addresseeId: target.id });
  return NextResponse.json({ ok: true });
}

/** Accept or decline an incoming friend request. */
export async function PATCH(request: Request) {
  const guard = await requireSession();
  if ('error' in guard) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  await ensureSocialTables();

  let body: { requestId?: string; action?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const requestId = body?.requestId ?? '';
  const action = body?.action;
  if (!requestId || (action !== 'accept' && action !== 'decline')) {
    return NextResponse.json({ error: 'bad-request' }, { status: 400 });
  }

  // only the addressee decides on a pending request
  const updated = await db()
    .update(schema.friendships)
    .set(action === 'accept' ? { status: 'accepted', respondedAt: new Date() } : { respondedAt: new Date() })
    .where(and(eq(schema.friendships.id, requestId), eq(schema.friendships.addresseeId, guard.userId), eq(schema.friendships.status, 'pending')))
    .returning({ id: schema.friendships.id });
  if (updated.length === 0) return NextResponse.json({ error: 'not-found' }, { status: 404 });

  if (action === 'decline') {
    await db().delete(schema.friendships).where(eq(schema.friendships.id, requestId));
  }
  return NextResponse.json({ ok: true });
}

/** Unfriend, or cancel an outgoing request. Either party may remove the row. */
export async function DELETE(request: Request) {
  const guard = await requireSession();
  if ('error' in guard) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  await ensureSocialTables();

  const requestId = new URL(request.url).searchParams.get('id') ?? '';
  if (!requestId) return NextResponse.json({ error: 'need-id' }, { status: 400 });

  const deleted = await db()
    .delete(schema.friendships)
    .where(and(eq(schema.friendships.id, requestId), or(eq(schema.friendships.requesterId, guard.userId), eq(schema.friendships.addresseeId, guard.userId))))
    .returning({ id: schema.friendships.id });
  if (deleted.length === 0) return NextResponse.json({ error: 'not-found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
