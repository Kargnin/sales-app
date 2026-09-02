import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';
import { config } from '../config.js';

export const pool = new Pool({
  connectionString: config.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10_000,
});

pool.on('connect', () => {
  console.log(
    JSON.stringify({
      level: 'debug',
      message: 'New PostgreSQL connection established',
      timestamp: new Date().toISOString(),
    }),
  );
});

pool.on('error', (error) => {
  console.error(
    JSON.stringify({
      level: 'error',
      message: 'Idle PostgreSQL connection error',
      error: error.message,
      timestamp: new Date().toISOString(),
    }),
  );
});

export const db = drizzle(pool, { schema });

let closePromise: Promise<void> | undefined;

export function closeDatabase(): Promise<void> {
  closePromise ??= pool.end();
  return closePromise;
}
