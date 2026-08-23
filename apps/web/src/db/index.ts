import { drizzle } from 'drizzle-orm/neon-http';
import { neon } from '@neondatabase/serverless';
import * as schema from './schema';

export function isDbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

function createClient() {
  const sql = neon(process.env.DATABASE_URL!);
  return drizzle(sql, { schema });
}

let client: ReturnType<typeof createClient> | null = null;

export function db(): ReturnType<typeof createClient> {
  if (!isDbConfigured()) {
    throw new Error('DATABASE_URL is not configured');
  }
  if (!client) {
    client = createClient();
  }
  return client;
}

export { schema };
