import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { DONATE_LINKS, getSupporterStatus } from '@/lib/supporters';

export const runtime = 'nodejs';

/**
 * Support-screen data: payment platform links (public) plus the signed-in
 * user's supporter status and donation history.
 */
export async function GET() {
  const links = DONATE_LINKS.map(({ platform, url, note }) => ({ platform, url, note }));

  const session = await auth().catch(() => null);
  if (!session?.user?.id) {
    return NextResponse.json({ links, supporter: null });
  }

  const supporter = await getSupporterStatus(session.user.id);
  return NextResponse.json({ links, supporter });
}
