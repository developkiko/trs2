import { readFileSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import { verify } from '@node-rs/argon2';

const url = readFileSync('E:/WORK/9---GameDev/AE2RM/apps/web/.env.local', 'utf8')
  .split(/\r?\n/).find((line) => line.startsWith('DATABASE_URL=')).slice('DATABASE_URL='.length).trim();
const sql = neon(url);

const [user] = await sql`select id, username, role, banned_at, password_hash from users where username = 'admin'`;
if (!user) {
  console.log('NO USER admin');
  process.exit(1);
}
console.log('user:', user.id, user.username, user.role, 'banned:', user.banned_at, 'hash prefix:', String(user.password_hash).slice(0, 20));
const ok = await verify(user.password_hash, 'QWEzxc123!@#');
console.log('verify QWEzxc123!@#:', ok);
