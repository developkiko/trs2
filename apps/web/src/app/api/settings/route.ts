import { NextResponse } from 'next/server';
import { getSiteSettings } from '@/lib/site-settings';

export const runtime = 'nodejs';

/** Public site settings: lobby defaults/limits, registration gate, motd. */
export async function GET() {
  return NextResponse.json(await getSiteSettings());
}
