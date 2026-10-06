import { NextResponse } from 'next/server';
import { recordAdminAction, requireAdmin } from '@/lib/admin';
import { getSiteSettings, setSiteSetting } from '@/lib/site-settings';
import { telegramAuthEnabled } from '@/lib/telegram';
import { sanitizeSiteSettings } from '@trs/shared';

export const runtime = 'nodejs';

/** Site settings for the admin panel. */
export async function GET() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }
  return NextResponse.json({
    telegramAuth: await telegramAuthEnabled(),
    ...(await getSiteSettings()),
  });
}

/** Flip a site-wide runtime setting. */
export async function PUT(request: Request) {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  let body: { telegramAuth?: boolean; settings?: unknown } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!body) return NextResponse.json({ error: 'bad-request' }, { status: 400 });

  if (typeof body.telegramAuth === 'boolean') {
    await setSiteSetting('telegramAuth', body.telegramAuth);
    await recordAdminAction(guard, 'site.telegram_auth', 'telegram', { enabled: body.telegramAuth });
    return NextResponse.json({ ok: true, telegramAuth: body.telegramAuth });
  }

  if (body.settings !== undefined) {
    const clean = sanitizeSiteSettings(body.settings);
    await Promise.all([
      setSiteSetting('lobbyDefaults', clean.lobbyDefaults),
      setSiteSetting('lobbyLimits', clean.lobbyLimits),
      setSiteSetting('registrationOpen', clean.registrationOpen),
      setSiteSetting('motd', clean.motd),
      setSiteSetting('hiddenOfficialMaps', clean.hiddenOfficialMaps),
    ]);
    await recordAdminAction(guard, 'site.settings', 'site', {
      lobbyDefaults: clean.lobbyDefaults,
      lobbyLimits: clean.lobbyLimits,
      registrationOpen: clean.registrationOpen,
      motd: clean.motd,
      hiddenOfficialMaps: clean.hiddenOfficialMaps,
    });
    return NextResponse.json({ ok: true, settings: clean });
  }

  return NextResponse.json({ error: 'bad-request' }, { status: 400 });
}
