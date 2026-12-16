import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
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
