import { NextResponse } from 'next/server';
import { isDbConfigured } from '@/db';

export const runtime = 'nodejs';

export async function GET() {
  const dbReady = isDbConfigured();
  return NextResponse.json({
    db: dbReady,
    auth: dbReady,
  });
}
