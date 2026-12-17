import { closeDatabase } from './db/connection.js';
import { replayRetention } from './services/retention-worker.js';

try {
  await replayRetention();
  console.log('Retention replay complete.');
} catch {
  console.error('Retention replay incomplete. Keep the restore offline.');
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
