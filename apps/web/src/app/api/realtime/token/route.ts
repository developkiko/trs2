import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { db, isDbConfigured } from '@/db';

export const runtime = 'nodejs';

const encoder = new TextEncoder();

function b64urlEncode(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sign(payload: object, secret: string): Promise<string> {
  const payloadPart = b64urlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadPart));
  return `${payloadPart}.${b64urlEncode(new Uint8Array(signature))}`;
}

export async function POST(request: Request) {
  const secret = process.env.AUTH_SECRET ?? 'trs-dev-secret-change-me';

  let body: { uid?: string; name?: string } | null = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }

  let chatBannedUntilMs = 0;

  if (isDbConfigured()) {
    const session = await auth();
    if (!session?.user?.name) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    }
    // lobby-creation ban gate: banned players can join lobbies but not host
    try {
      const { ensureProfileColumns } = await import('@/lib/social');
      await ensureProfileColumns();
      const check = await import('drizzle-orm').then((orm) =>
        db().execute<{ lobby_ban_until: string | null; chat_ban_until: string | null }>(
          orm.sql`select lobby_ban_until::text as lobby_ban_until, chat_ban_until::text as chat_ban_until from users where id = ${session.user.id} limit 1`,
        ),
      );
      const until = check.rows[0]?.lobby_ban_until ?? null;
      if (until && new Date(until) > new Date()) {
        return NextResponse.json({ error: 'lobby-banned', until }, { status: 403 });
      }
      const chatUntil = check.rows[0]?.chat_ban_until ?? null;
      if (chatUntil && new Date(chatUntil) > new Date()) {
        // soft-ban rides in the token as a claim; the worker enforces it on chat sends
        chatBannedUntilMs = new Date(chatUntil).getTime();
      }
    } catch {
      // gate is best-effort: missing schema means no ban exists
    }
    const token = await sign(
      {
        uid: session.user.id,
        name: session.user.name,
        role: session.user.role ?? 'user',
        exp: Math.floor(Date.now() / 1000) + 3600,
        ...(chatBannedUntilMs ? { cb: chatBannedUntilMs } : {}),
      },
      secret,
    );
    return NextResponse.json({ token, uid: session.user.id });
  }

  // Fallback (no database): trust a client-declared identity for local play.
  const uid = String(body?.uid ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || `guest-${Math.random().toString(36).slice(2, 10)}`;
  const name = String(body?.name ?? '').slice(0, 24) || `Guest-${uid.slice(-4)}`;
  const token = await sign(
    {
      uid,
      name,
      role: 'user',
      exp: Math.floor(Date.now() / 1000) + 6 * 3600,
    },
    secret,
  );
  return NextResponse.json({ token, uid });
}
