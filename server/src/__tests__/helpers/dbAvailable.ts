import { Client } from 'pg';
import { describe } from 'vitest';
import { config } from '../../config.js';

/**
 * Probes for a reachable PostgreSQL database at module load.
 *
 * Integration tests are wrapped in `describeIfDb` so the suite still passes
 * (with a clear skip message) when no database server is running. The warning
 * tells the user how to prepare PostgreSQL and re-run. CI always starts a
 * PostgreSQL service container, so nothing is skipped there — this only affects
 * local dev machines without a DB up.
 */
async function probeDb(): Promise<boolean> {
  const client = new Client({
    connectionString: config.DATABASE_URL,
    connectionTimeoutMillis: 1_500,
  });

  try {
    await client.connect();
    await client.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

function describeDatabaseTarget(): string {
  const target = new URL(config.DATABASE_URL);
  const databaseName = decodeURIComponent(target.pathname.replace(/^\//, ''));
  return `${target.hostname}:${target.port || '5432'}/${databaseName}`;
}

export const dbAvailable = await probeDb();

if (!dbAvailable) {
  if (process.env.CI) {
    throw new Error(
      `PostgreSQL is required in CI but is not reachable at ${describeDatabaseTarget()}.`,
    );
  }

  console.warn(
    `\n⚠️  PostgreSQL is NOT reachable (tried ${describeDatabaseTarget()}).\n` +
      `    DB integration test suites were SKIPPED.\n` +
      `    Start the configured PostgreSQL service, apply migrations, and re-run:\n` +
      `      npm run db:migrate\n` +
      '      npm test\n',
  );
}

export const describeIfDb: ReturnType<typeof describe.skipIf> =
  describe.skipIf(!dbAvailable);
