import 'dotenv/config';
import { eq } from 'drizzle-orm';
import { db, isDbConfigured, schema } from '../src/db';
import { hashPassword } from '../src/auth';

async function main() {
  if (!isDbConfigured()) {
    console.error('DATABASE_URL is not set. See SETUP.md (Neon).');
    process.exit(1);
  }

  const username = (process.env.ADMIN_USERNAME ?? 'admin').toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? 'QWEzxc123!@#';

  const [existing] = await db()
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.username, username))
    .limit(1);

  const passwordHash = await hashPassword(password);

  if (existing) {
    await db()
      .update(schema.users)
      .set({ passwordHash, role: 'admin', updatedAt: new Date() })
      .where(eq(schema.users.id, existing.id));
    console.log(`admin "${username}" updated (password reset, role=admin)`);
  } else {
    const [user] = await db()
      .insert(schema.users)
      .values({ username, passwordHash, displayName: 'Admin', role: 'admin' })
      .returning({ id: schema.users.id });
    await db().insert(schema.userStats).values({ userId: user.id }).onConflictDoNothing();
    console.log(`admin "${username}" created (role=admin)`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
