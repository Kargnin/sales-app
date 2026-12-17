import { app } from './app.js';
import { config } from './config.js';
import { closeDatabase } from './db/connection.js';
import { closeRateLimiter } from './middleware/rateLimiter.js';
import { createShutdown } from './shutdown.js';
import { cleanupVisitPhotoUploads } from './services/visit-photo.service.js';
import { runShopNoticeBatch } from './services/shop-events.js';
import {
  cleanupReadNotifications,
  notificationCleanupLimit,
} from './services/notification.service.js';
import {
  checkRetentionReady,
  runRetentionBatch,
} from './services/retention-worker.js';

// A restored database stays offline until the current ledger has replayed.
await checkRetentionReady().catch(async () => {
  closeRateLimiter();
  await closeDatabase();
  throw new Error('Retention readiness check failed. API remains offline.');
});

// ─── Start Server ────────────────────────────────────
// NOTE: the HTTP listener lives ONLY in this entry file, never in app.ts.
// Importing app.ts (e.g. from tests) must not bind a port.
const listener = { port: config.PORT, host: config.HOST };
const server = app.listen(listener, (error?: Error) => {
  if (error) {
    console.error('Unable to start HTTP listener:', error.message);
    process.exitCode = 1;
    stop();
    return;
  }
  const address = server.address();
  const port =
    address && typeof address === 'object' ? address.port : config.PORT;
  console.log(
    JSON.stringify({
      level: 'info',
      message: `Server running on http://localhost:${port}`,
      health: `http://localhost:${port}/api/health`,
      timestamp: new Date().toISOString(),
    }),
  );
});

let nextInboxCleanup = 0;
async function compactInbox() {
  if (Date.now() < nextInboxCleanup) return;
  const removed = await cleanupReadNotifications();
  // Drain an existing backlog one page per tick. Poll hourly when caught up.
  if (removed < notificationCleanupLimit)
    nextInboxCleanup = Date.now() + 60 * 60_000;
}

let cleanup: Promise<unknown> | undefined;
const timer = setInterval(() => {
  if (cleanup) return;
  cleanup = Promise.all([
    cleanupVisitPhotoUploads().catch(() =>
      console.error('Visit photo cleanup failed. Will retry.'),
    ),
    runShopNoticeBatch().catch(() =>
      console.error('Shop notification batch failed. Will retry.'),
    ),
    compactInbox().catch(() =>
      console.error('Notification cleanup failed. Will retry.'),
    ),
    runRetentionBatch().catch(() =>
      console.error('Retention batch failed. Will retry.'),
    ),
  ]).finally(() => {
    cleanup = undefined;
  });
}, 60_000).unref();

const shutdown = createShutdown(server, async () => {
  clearInterval(timer);
  try {
    await cleanup;
    await closeDatabase();
  } finally {
    closeRateLimiter();
  }
});

function stop() {
  shutdown().catch(() => {
    console.error('Server shutdown failed.');
    process.exitCode = 1;
  });
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
