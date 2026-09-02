import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

function getMigrationDatabaseUrl(): string {
  const directDatabaseUrl = process.env.MIGRATION_DATABASE_URL?.trim();
  const runtimeDatabaseUrl = process.env.DATABASE_URL?.trim();

  if (process.env.NODE_ENV === 'production' && !directDatabaseUrl) {
    throw new Error(
      'MIGRATION_DATABASE_URL is required in production; do not run schema migrations through the pooled runtime URL.',
    );
  }

  const databaseUrl = directDatabaseUrl || runtimeDatabaseUrl;

  if (!databaseUrl) {
    throw new Error(
      'MIGRATION_DATABASE_URL or DATABASE_URL is required to apply migrations.',
    );
  }

  const parsedUrl = new URL(databaseUrl);
  if (
    process.env.NODE_ENV === 'production' &&
    parsedUrl.hostname.includes('-pooler')
  ) {
    throw new Error(
      'MIGRATION_DATABASE_URL must be a direct PostgreSQL connection in production, not a Neon pooled host.',
    );
  }

  return databaseUrl;
}

const migrationsFolder = fileURLToPath(
  new URL('../../drizzle/', import.meta.url),
);

async function runMigrations(): Promise<void> {
  const pool = new Pool({
    connectionString: getMigrationDatabaseUrl(),
    max: 1,
    connectionTimeoutMillis: 10_000,
  });

  pool.on('error', (error) => {
    console.error('PostgreSQL migration connection error:', error.message);
  });

  try {
    const migrationDb = drizzle(pool);
    await migrate(migrationDb, { migrationsFolder });
    console.log('PostgreSQL migrations applied successfully.');
  } finally {
    await pool.end();
  }
}

runMigrations().catch((error: unknown) => {
  console.error('PostgreSQL migration failed:', error);
  process.exitCode = 1;
});
