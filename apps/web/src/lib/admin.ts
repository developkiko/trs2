import { auth } from '@/auth';
import { isDbConfigured } from '@/db';

export type AdminCheck =
  | { ok: true; userId: string; username: string }
  | { ok: false; status: number; error: string };

export async function requireAdmin(): Promise<AdminCheck> {
  if (!isDbConfigured()) {
    return { ok: false, status: 503, error: 'db-unavailable' };
  }
  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, status: 401, error: 'unauthorized' };
  }
  if (session.user.role !== 'admin') {
    return { ok: false, status: 403, error: 'forbidden' };
  }
  return { ok: true, userId: session.user.id, username: session.user.name ?? '' };
}
