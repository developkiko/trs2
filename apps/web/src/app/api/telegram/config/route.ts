import { NextResponse } from 'next/server';
import { telegramBotConfigured, telegramBotUsername } from '@/lib/telegram';
import { isDbConfigured } from '@/db';

export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({
    enabled: telegramBotConfigured() && isDbConfigured(),
    botUsername: telegramBotConfigured() ? telegramBotUsername() : null,
  });
}
