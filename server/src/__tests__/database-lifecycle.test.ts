import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firebaseProject } from '../config.js';
import { db } from '../db/connection.js';
import { requestError } from '../db/errors.js';

const local = {
  GCLOUD_PROJECT: 'demo-tests',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:18180',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:19089',
};

describe('Firebase project boundaries', () => {
  it('selects the explicit project and keeps development isolated', () => {
    expect(firebaseProject(local)).toBe('demo-tests');
    expect(
      firebaseProject({
        NODE_ENV: 'production',
        GCLOUD_PROJECT: 'sales-cloud',
      }),
    ).toBe('sales-cloud');
  });

  it.each([
    {},
    { NODE_ENV: 'production', ...local },
    { GCLOUD_PROJECT: 'demo-tests' },
    { ...local, FIRESTORE_EMULATOR_HOST: undefined },
    { ...local, FIREBASE_AUTH_EMULATOR_HOST: 'example.com:9099' },
    { ...local, GCLOUD_PROJECT: 'sales-cloud' },
    { NODE_ENV: 'test', GCLOUD_PROJECT: 'sales-cloud' },
  ])('rejects an unsafe or incomplete project selection (%#)', (env) => {
    expect(() => firebaseProject(env)).toThrow();
  });
});

describe('Provider configuration', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    'APPLE_CLIENT_ID',
    'APPLE_CLIENT_SECRET',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
  ])(
    'requires %s for ordinary sign-in even with local emulators',
    async (missing) => {
      vi.stubEnv(missing, '');
      vi.resetModules();
      await expect(import('../config.js')).rejects.toThrow(missing);
    },
  );

  it.each([
    ['PORT', '4444'],
    ['PUBLIC_APP_ORIGIN', 'https://app.example.org'],
  ])(
    'rejects a conflicting %s for local Google testing',
    async (key, value) => {
      vi.stubEnv('NODE_ENV', 'development');
      vi.stubEnv('AUTH_PROFILE', 'google-local');
      vi.stubEnv(key, value);
      vi.resetModules();
      await expect(import('../config.js')).rejects.toThrow(/google-local/);
    },
  );
});

describe('Firestore transaction lifecycle', () => {
  it('rolls back the complete command on a duplicate create, then accepts a fresh transaction', async () => {
    const existing = db.collection('transactionTests').doc(randomUUID());
    const fresh = db.collection('transactionTests').doc(randomUUID());
    await existing.create({ version: 1 });
    const command = db.runTransaction(async (tx) => {
      tx.create(fresh, { version: 1 });
      tx.create(existing, { version: 2 });
    });
    await expect(command.catch(requestError)).resolves.toMatchObject({
      status: 409,
    });
    expect((await existing.get()).data()).toEqual({ version: 1 });
    expect((await fresh.get()).exists).toBe(false);
    await db.runTransaction(async (tx) => {
      tx.create(fresh, { version: 1 });
    });
    expect((await fresh.get()).exists).toBe(true);
  });
});
