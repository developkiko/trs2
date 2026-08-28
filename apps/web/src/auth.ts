import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { eq } from 'drizzle-orm';
import { hash, verify } from '@node-rs/argon2';
import { db, isDbConfigured, schema } from '@/db';
import { verifyTelegramWidget, verifyTelegramInitData, telegramAuthEnabled } from '@/lib/telegram';

const ARGON_OPTS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

export interface TelegramAuthResult {
  ok: boolean;
  userId?: string;
  username?: string;
  role?: string;
  linked?: boolean; // true when an existing account was linked (not created)
}

/**
 * Sign in (or auto-create an account) via verified Telegram user data.
 * Merge rules:
 *  - telegram_id already known -> log into that account
 *  - existing username "tg:<id>" -> adopt it
 *  - otherwise create a fresh account (role user, no password)
 */
export async function authenticateTelegramUser(tgUser: { id: number; username?: string; first_name?: string }): Promise<TelegramAuthResult> {
  if (!isDbConfigured()) return { ok: false };
  const telegramId = BigInt(tgUser.id);

  const [byTg] = await db().select().from(schema.users).where(eq(schema.users.telegramId, telegramId)).limit(1);
  if (byTg) {
    if (byTg.bannedAt) return { ok: false };
    return { ok: true, userId: byTg.id, username: byTg.username, role: byTg.role };
  }

  const derivedUsername = `tg_${tgUser.username ?? tgUser.id}`;
  const [byName] = await db().select().from(schema.users).where(eq(schema.users.username, derivedUsername.toLowerCase())).limit(1);
  if (byName) {
    if (byName.bannedAt) return { ok: false };
    if (!byName.telegramId) {
      await db().update(schema.users).set({ telegramId, updatedAt: new Date() }).where(eq(schema.users.id, byName.id));
    }
    return { ok: true, userId: byName.id, username: byName.username, role: byName.role, linked: true };
  }

  const displayName = (tgUser.first_name ?? derivedUsername).slice(0, 32);
  const [created] = await db()
    .insert(schema.users)
    .values({
      username: derivedUsername.toLowerCase(),
      passwordHash: 'telegram:',
      displayName,
      role: 'user',
      telegramId,
    })
    .returning({ id: schema.users.id, username: schema.users.username, role: schema.users.role });
  await db().insert(schema.userStats).values({ userId: created.id }).onConflictDoNothing();
  return { ok: true, userId: created.id, username: created.username, role: created.role };
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON_OPTS);
}

export async function verifyPassword(hashValue: string, password: string): Promise<boolean> {
  try {
    return await verify(hashValue, password);
  } catch {
    return false;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET ?? 'trs-dev-secret-change-me',
  trustHost: true,
  session: { strategy: 'jwt' },
  pages: {
    // we use a custom client-side login screen; NextAuth's own pages stay unused
    signIn: '/login',
  },
  providers: [
    Credentials({
      credentials: {
        username: { label: 'Username', type: 'text' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!isDbConfigured()) return null;
        const username = String(credentials?.username ?? '').trim().toLowerCase();
        const password = String(credentials?.password ?? '');
        if (!username || !password) return null;

        const [user] = await db()
          .select()
          .from(schema.users)
          .where(eq(schema.users.username, username))
          .limit(1);
        if (!user || user.bannedAt) return null;
        if (user.passwordHash.startsWith('telegram:')) return null; // passwordless telegram account
        if (!(await verifyPassword(user.passwordHash, password))) return null;

        return { id: user.id, name: user.username, role: user.role } as const;
      },
    }),
    Credentials({
      id: 'telegram-widget',
      credentials: {
        query: { label: 'Widget query string', type: 'text' },
      },
      async authorize(credentials) {
        if (!isDbConfigured() || !(await telegramAuthEnabled())) return null;
        const query = String(credentials?.query ?? '');
        if (!query) return null;
        const params = new URLSearchParams(query);
        const tgUser = await verifyTelegramWidget(params, process.env.TELEGRAM_BOT_TOKEN!);
        if (!tgUser) return null;
        const result = await authenticateTelegramUser(tgUser);
        if (!result.ok || !result.userId) return null;
        return { id: result.userId, name: result.username, role: result.role } as const;
      },
    }),
    Credentials({
      id: 'telegram-initdata',
      credentials: {
        initData: { label: 'Mini App initData', type: 'text' },
      },
      async authorize(credentials) {
        if (!isDbConfigured() || !(await telegramAuthEnabled())) return null;
        const initData = String(credentials?.initData ?? '');
        if (!initData) return null;
        const verified = await verifyTelegramInitData(initData, process.env.TELEGRAM_BOT_TOKEN!);
        if (!verified) return null;
        const result = await authenticateTelegramUser(verified.user);
        if (!result.ok || !result.userId) return null;
        return { id: result.userId, name: result.username, role: result.role } as const;
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.uid = user.id;
        token.role = (user as { role?: string }).role ?? 'user';
      }
      return token;
    },
    async session({ session, token }) {
      if (token.uid) {
        session.user.id = String(token.uid);
        session.user.role = (token.role as string) ?? 'user';
        session.user.name = token.name ?? '';
      }
      return session;
    },
  },
});
