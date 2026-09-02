import 'dotenv/config';

function requireEnv(key: string): string {
  const value = process.env[key]?.trim();
  if (!value) {
    console.error(`FATAL: Required environment variable ${key} is not set.`);
    process.exit(1);
  }
  return value;
}

function validatePostgresUrl(key: string, value: string): string {
  try {
    const url = new URL(value);
    if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
      throw new Error('unsupported protocol');
    }
  } catch {
    console.error(
      `FATAL: ${key} must be a valid postgres:// or postgresql:// connection URL.`,
    );
    process.exit(1);
  }

  return value;
}

const databaseUrl = validatePostgresUrl(
  'DATABASE_URL',
  requireEnv('DATABASE_URL'),
);
const migrationDatabaseUrlValue = process.env.MIGRATION_DATABASE_URL?.trim();

export const config = {
  JWT_SECRET: requireEnv('JWT_SECRET'),
  JWT_REFRESH_SECRET: requireEnv('JWT_REFRESH_SECRET'),
  PORT: parseInt(process.env.PORT || '3001', 10),
  DATABASE_URL: databaseUrl,
  MIGRATION_DATABASE_URL: migrationDatabaseUrlValue
    ? validatePostgresUrl('MIGRATION_DATABASE_URL', migrationDatabaseUrlValue)
    : undefined,
  REDIS_URL: process.env.REDIS_URL,
  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:5173',
} as const;
