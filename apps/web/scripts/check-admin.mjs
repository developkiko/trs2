import { readFileSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';

const url = readFileSync('E:/WORK/9---GameDev/AE2RM/apps/web/.env.local', 'utf8')
  .split(/\r?\n/).find((line) => line.startsWith('DATABASE_URL=')).slice('DATABASE_URL='.length).trim();
const sql = neon(url);
const users = await sql`select username, role from users order by created_at`;
console.log('users:', users.map((u) => `${u.username}(${u.role})`).join(', '));
