import { NextResponse } from 'next/server';
import { telegramAuthEnabled, telegramBotUsername } from '@/lib/telegram';
import { isDbConfigured } from '@/db';

export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({
    enabled: await telegramAuthEnabled() && isDbConfigured(),
    botUsername: (await telegramAuthEnabled()) ? telegramBotUsername() : null,
  });
}
