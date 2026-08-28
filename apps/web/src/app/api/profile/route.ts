import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, isDbConfigured, schema } from '@/db';
import { auth } from '@/auth';
import { ensureSocialTables, getAvatar, isValidAvatarDataUrl, setAvatar } from '@/lib/social';

export const runtime = 'nodejs';

export async function GET() {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const [user] = await db()
    .select({
      id: schema.users.id,
      username: schema.users.username,
      displayName: schema.users.displayName,
      role: schema.users.role,
      createdAt: schema.users.createdAt,
      telegramId: schema.users.telegramId,
      settings: schema.users.settings,
    })
    .from(schema.users)
    .where(eq(schema.users.id, session.user.id))
    .limit(1);
  if (!user) {
    return NextResponse.json({ error: 'not-found' }, { status: 404 });
  }

  const [stats] = await db()
    .select()
    .from(schema.userStats)
    .where(eq(schema.userStats.userId, user.id))
    .limit(1);

  const mapCount = await db()
    .select({ id: schema.maps.id })
    .from(schema.maps)
    .where(eq(schema.maps.ownerId, user.id));

  let avatar: string | null = null;
  try {
    await ensureSocialTables();
    avatar = await getAvatar(user.id);
  } catch {
    // social schema not ready — profile still works without the avatar
  }

  return NextResponse.json({
    user: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      createdAt: user.createdAt,
      avatar,
      telegram: user.telegramId ? { id: Number(user.telegramId), username: null } : null,
    },
    settings: user.settings ?? {},
    stats: stats ?? { wins: 0, losses: 0, finished: 0 },
    mapCount: mapCount.length,
  });
}

/** Upload/replace the profile avatar (client-side resized data URL ≤ ~80 KB). */
export async function POST(request: Request) {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let body: { avatar?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!isValidAvatarDataUrl(body?.avatar)) {
    return NextResponse.json({ error: 'invalid-avatar' }, { status: 400 });
  }

  await ensureSocialTables();
  await setAvatar(session.user.id, body!.avatar);
  return NextResponse.json({ ok: true });
}

/** Remove the profile avatar. */
export async function DELETE() {
  if (!isDbConfigured()) {
    return NextResponse.json({ error: 'db-unavailable' }, { status: 503 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  await ensureSocialTables();
  await setAvatar(session.user.id, null);
  return NextResponse.json({ ok: true });
}
