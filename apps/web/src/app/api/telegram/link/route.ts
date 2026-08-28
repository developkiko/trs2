import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db, isDbConfigured, schema } from '@/db';
import { auth } from '@/auth';
import { verifyTelegramWidget, telegramAuthEnabled } from '@/lib/telegram';

export const runtime = 'nodejs';

/**
 * Link the verified Telegram account to the *currently signed-in* user.
 * Body: { query: "<widget data-check params>" }
 */
export async function POST(request: Request) {
  if (!isDbConfigured() || !(await telegramAuthEnabled())) {
    return NextResponse.json({ error: 'telegram-unavailable' }, { status: 503 });
  }
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  let body: { query?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!body?.query) return NextResponse.json({ error: 'bad-json' }, { status: 400 });

  const tgUser = await verifyTelegramWidget(new URLSearchParams(body.query), process.env.TELEGRAM_BOT_TOKEN!);
  if (!tgUser) return NextResponse.json({ error: 'invalid-widget-data' }, { status: 400 });

  const telegramId = BigInt(tgUser.id);
  const [existingOwner] = await db()
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.telegramId, telegramId)))
    .limit(1);
  if (existingOwner && existingOwner.id !== session.user.id) {
    return NextResponse.json({ error: 'telegram-taken' }, { status: 409 });
  }

  await db()
    .update(schema.users)
    .set({ telegramId, updatedAt: new Date() })
    .where(eq(schema.users.id, session.user.id));

  return NextResponse.json({ ok: true, telegram: { id: tgUser.id, username: tgUser.username ?? null } });
}
