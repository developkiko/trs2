import { readFileSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import { hash } from '@node-rs/argon2';

const url = readFileSync('E:/WORK/9---GameDev/AE2RM/apps/web/.env.local', 'utf8')
  .split(/\r?\n/).find((line) => line.startsWith('DATABASE_URL=')).slice('DATABASE_URL='.length).trim();

const sql = neon(url);
const username = 'admin';
const password = 'QWEzxc123!@#';
const passwordHash = await hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });

const existing = await sql`select id from users where username = ${username}`;
if (existing.length > 0) {
  await sql`update users set password_hash = ${passwordHash}, role = 'admin', updated_at = now() where username = ${username}`;
  await sql`insert into user_stats (user_id) values (${existing[0].id}) on conflict do nothing`;
  console.log('admin updated (password reset, role=admin)');
} else {
  const [user] = await sql`insert into users (username, password_hash, display_name, role) values (${username}, ${passwordHash}, 'Admin', 'admin') returning id`;
  await sql`insert into user_stats (user_id) values (${user.id}) on conflict do nothing`;
  console.log('admin created (role=admin)');
}

const tables = await sql`select table_name from information_schema.tables where table_schema = 'public' order by table_name`;
console.log('tables:', tables.map((t) => t.table_name).join(', '));
