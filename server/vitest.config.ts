import { basename } from 'node:path';
import { defineConfig } from 'vitest/config';
import type { Reporter } from 'vitest/reporters';
import { testEnvironment } from './src/__tests__/helpers/environment.js';

if (
  process.env.GCLOUD_PROJECT !== 'demo-sales-app' ||
  !process.env.FIRESTORE_EMULATOR_HOST ||
  !process.env.FIREBASE_AUTH_EMULATOR_HOST
) {
  throw new Error(
    'Run npm run test:emulator --workspace=server to start isolated Firestore and Auth tests.',
  );
}

// Keep focused local runs available while requiring the whole database gate in CI.
const fullRun =
  process.env.CI || process.env.npm_lifecycle_event === 'test:emulator';
const databaseCoverage: Reporter = {
  onTestRunEnd(modules) {
    const missing = new Set([
      'auth.test.ts',
      'authorization.test.ts',
      'salesman-access.test.ts',
      'bounded-lists.test.ts',
      'dashboard.test.ts',
      'firebase-exchange.test.ts',
      'invitations.test.ts',
      'firestore-rules.test.ts',
      'database-lifecycle.test.ts',
      'firestore-invariants.test.ts',
      'visit-photos.test.ts',
      'visit-evidence.test.ts',
      'visit-review.test.ts',
      'field-visits.test.ts',
      'field-orders.test.ts',
      'visit-photo-store.test.ts',
      'retention-worker.test.ts',
      'identity-erasure.test.ts',
      'tenant-erasure.test.ts',
      'order-concurrency.test.ts',
      'orders-payments.test.ts',
      'order-lifecycle.test.ts',
      'order-signing.test.ts',
      'shop-rejection.test.ts',
      'shop-review.test.ts',
      'shop-lifecycle.test.ts',
      'shop-map.test.ts',
      'shop-events.test.ts',
      'notifications.e2e.test.ts',
      'inbox.test.ts',
    ]);
    for (const file of modules) {
      const name = basename(file.moduleId);
      for (const test of file.children.allTests()) {
        if (test.result().state === 'passed') missing.delete(name);
        if (test.result().state === 'skipped') {
          console.error(`Skipped required test: ${name} > ${test.fullName}`);
          process.exitCode = 1;
        }
      }
    }
    if (missing.size) {
      console.error(
        `Required emulator suites did not run successfully: ${[...missing].join(', ')}`,
      );
      process.exitCode = 1;
    }
  },
};

export default defineConfig({
  test: {
    reporters: fullRun ? ['default', databaseCoverage] : ['default'],
    globals: true,
    environment: 'node',
    setupFiles: ['./src/__tests__/helpers/setup.ts'],
    env: testEnvironment,
    // Suites share one emulator. Limit simultaneous suites while retaining
    // the concurrent commands inside each transaction and authorization test.
    minWorkers: 1,
    maxWorkers: 3,
    // Competing Firestore emulator transactions can take several seconds to retry.
    testTimeout: 30000,
    hookTimeout: 30000,
    coverage: {
      provider: 'istanbul',
      reporter: ['text', 'text-summary'],
      include: ['src/**/*.ts'],
      exclude: ['src/__tests__/**', 'src/db/**', 'src/types/**'],
    },
  },
});
