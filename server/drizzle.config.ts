import { defineConfig } from 'drizzle-kit';
import 'dotenv/config';

const directDatabaseUrl = process.env.MIGRATION_DATABASE_URL?.trim();
const runtimeDatabaseUrl = process.env.DATABASE_URL?.trim();

if (process.env.NODE_ENV === 'production' && !directDatabaseUrl) {
  throw new Error(
    'MIGRATION_DATABASE_URL is required for production Drizzle commands.',
  );
}

const migrationDatabaseUrl = directDatabaseUrl || runtimeDatabaseUrl;

if (!migrationDatabaseUrl) {
  throw new Error(
    'MIGRATION_DATABASE_URL or DATABASE_URL is required for Drizzle commands.',
  );
}

const parsedMigrationUrl = new URL(migrationDatabaseUrl);
if (
  process.env.NODE_ENV === 'production' &&
  parsedMigrationUrl.hostname.includes('-pooler')
) {
  throw new Error(
    'MIGRATION_DATABASE_URL must use a direct PostgreSQL host in production, not a Neon pooled host.',
  );
}

export default defineConfig({
  out: './drizzle',
  schema: './src/db/schema.ts',
  dialect: 'postgresql',
  dbCredentials: {
    url: migrationDatabaseUrl,
  },
  strict: true,
  verbose: true,
});
