import { NextResponse } from 'next/server';
import { recordAdminAction, requireAdmin } from '@/lib/admin';
import { setSiteSetting } from '@/lib/site-settings';
import { telegramAuthEnabled } from '@/lib/telegram';

export const runtime = 'nodejs';

/** Site settings for the admin panel. */
export async function GET() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  return NextResponse.json({
    telegramAuth: await telegramAuthEnabled(),
  });
}

/** Flip a site-wide runtime setting. */
export async function PUT(request: Request) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  let body: { telegramAuth?: boolean } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (typeof body?.telegramAuth !== 'boolean') {
    return NextResponse.json({ error: 'bad-request' }, { status: 400 });
  }

  await setSiteSetting('telegramAuth', body.telegramAuth);
  await recordAdminAction(guard, 'site.telegram_auth', 'telegram', { enabled: body.telegramAuth });
  return NextResponse.json({ ok: true, telegramAuth: body.telegramAuth });
}
