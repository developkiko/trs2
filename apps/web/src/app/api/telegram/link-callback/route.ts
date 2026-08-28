import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db, isDbConfigured, schema } from '@/db';
import { auth } from '@/auth';
import { verifyTelegramWidget, telegramAuthEnabled } from '@/lib/telegram';

export const runtime = 'nodejs';

/**
 * Popup landing for the profile "Link Telegram" flow: the OAuth popup lands
 * here with widget params; we verify + attach to the signed-in account and
 * close the window.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const fail = (reason: string) => new Response(
    `<!doctype html><html><body><p style="font-family:sans-serif;color:#c22">${reason}</p><script>window.close()</script></body></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );

  if (!isDbConfigured() || !(await telegramAuthEnabled())) return fail('telegram unavailable');
  const session = await auth();
  if (!session?.user?.id) return fail('unauthorized');

  const query = url.searchParams;
  if (!query.get('hash')) return fail('no widget payload');

  const tgUser = await verifyTelegramWidget(query, process.env.TELEGRAM_BOT_TOKEN!);
  if (!tgUser) return fail('invalid widget data');

  const telegramId = BigInt(tgUser.id);
  const [existingOwner] = await db()
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(eq(schema.users.telegramId, telegramId)))
    .limit(1);
  if (existingOwner && existingOwner.id !== session.user.id) return fail('this telegram is already linked to another account');

  await db()
    .update(schema.users)
    .set({ telegramId, updatedAt: new Date() })
    .where(eq(schema.users.id, session.user.id));

  return new Response(
    `<!doctype html><html><body><p style="font-family:sans-serif;color:#2a2">Telegram linked ✓</p><script>window.close()</script></body></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}
