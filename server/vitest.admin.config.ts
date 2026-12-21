import { defineConfig } from 'vitest/config';
import type { Reporter } from 'vitest/reporters';
import { testEnvironment } from './src/__tests__/helpers/environment.js';

if (
  process.env.GCLOUD_PROJECT !== 'demo-sales-app' ||
  !process.env.FIRESTORE_EMULATOR_HOST ||
  !process.env.FIREBASE_AUTH_EMULATOR_HOST
) {
  throw new Error('Run npm run test:admin --workspace=server.');
}

const browserCoverage: Reporter = {
  onTestRunEnd(modules) {
    const missing = new Set([
      'Google sign-in through Shop and Product setup to a refunded phone Order',
      'Apple sign-in through invitation, Shop and Visit review, deactivation and expiry',
      'Invited Salesman sign-in, Admin denial, connection recovery and sign-out',
      'Salesman sees shared approved Shops and only their own non-archived submissions',
      'Salesman retries registration, corrects a rejection and receives approval for the same Shop',
      'Salesman recovers a Visit Order and follows Admin approval and delivery in a separate session',
    ]);
    for (const file of modules) {
      for (const test of file.children.allTests()) {
        if (test.result().state === 'passed') missing.delete(test.name);
        if (test.result().state === 'skipped') missing.add(test.name);
      }
    }
    if (missing.size) {
      console.error('Required browser journeys did not pass:', [...missing]);
      process.exitCode = 1;
    }
  },
};

export default defineConfig({
  test: {
    reporters: ['default', browserCoverage],
    include: ['src/__tests__/admin.browser.ts'],
    env: {
      ...testEnvironment,
      DOTENV_CONFIG_PATH: '/dev/null',
      ADMIN_BROWSER: '1',
    },
    allowOnly: false,
    testTimeout: 90_000,
    hookTimeout: 180_000,
    retry: 0,
    silent: true,
  },
});
