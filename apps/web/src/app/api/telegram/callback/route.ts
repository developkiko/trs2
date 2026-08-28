import { NextResponse } from 'next/server';
import { signIn } from '@/auth';
import { isDbConfigured } from '@/db';
import { telegramAuthEnabled } from '@/lib/telegram';

export const runtime = 'nodejs';

/**
 * Server-side step of the Login Widget flow: the client page receives the
 * widget callback (tg-widget params), we verify + open a session via the
 * telegram-widget credentials provider, then redirect to /menu.
 */
export async function GET(request: Request) {
  if (!isDbConfigured() || !(await telegramAuthEnabled())) {
    return NextResponse.redirect(new URL('/?telegram=unavailable', request.url));
  }
  const url = new URL(request.url);
  const query = url.searchParams.toString();
  if (!query || !url.searchParams.get('hash')) {
    return NextResponse.redirect(new URL('/?telegram=invalid', request.url));
  }

  try {
    await signIn('telegram-widget', { query, redirect: false });
    return NextResponse.redirect(new URL('/?telegram=ok', request.url));
  } catch {
    return NextResponse.redirect(new URL('/?telegram=failed', request.url));
  }
}
