import { randomUUID } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config.js';
import { db, firebaseApp } from '../db/connection.js';

// Exercise public API requests with actual emulator-issued credentials. The
// Admin SDK bypasses rules and must only be used to create the test records.
const docs = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${config.GCLOUD_PROJECT}/databases/(default)/documents`;
const auth = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1`;

describe('Firestore Security Rules', () => {
  const tenantId = randomUUID();
  const userId = randomUUID();
  const shopPath = `tenants/${tenantId}/shops/${randomUUID()}`;
  let headers: { Authorization: string };

  beforeAll(async () => {
    await db.doc(shopPath).create({ tenantId, name: 'Existing' });
    await db
      .doc(`memberships/${userId}`)
      .create({ tenantId, role: 'admin', status: 'active' });
    const token = await getAuth(firebaseApp).createCustomToken(userId);
    const login = await fetch(
      `${auth}/accounts:signInWithCustomToken?key=demo`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, returnSecureToken: true }),
      },
    );
    expect(login.status).toBe(200);
    const { idToken } = await login.json();
    expect((await getAuth(firebaseApp).verifyIdToken(idToken)).uid).toBe(
      userId,
    );
    headers = { Authorization: `Bearer ${idToken}` };
  });

  it('forbids public reads and collection listings', async () => {
    expect((await fetch(`${docs}/tenants`)).status).toBe(403);
    expect((await fetch(`${docs}/${shopPath}`)).status).toBe(403);
  });

  it('keeps identity and private data off-limits even to a signed-in client', async () => {
    for (const path of [
      `memberships/${userId}`,
      `memberships/${randomUUID()}`,
      'sessions',
      shopPath,
    ]) {
      expect((await fetch(`${docs}/${path}`, { headers })).status).toBe(403);
    }
  });

  it('prevents direct creates, edits, deletes and privilege escalation', async () => {
    for (const path of [
      `memberships/${userId}`,
      `memberships/${randomUUID()}`,
      shopPath,
    ]) {
      const update = await fetch(`${docs}/${path}`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            role: { stringValue: 'admin' },
            tenantId: { stringValue: randomUUID() },
          },
        }),
      });
      expect(update.status).toBe(403);
    }
    expect(
      (await fetch(`${docs}/${shopPath}`, { headers, method: 'DELETE' }))
        .status,
    ).toBe(403);
    expect((await db.doc(shopPath).get()).data()?.name).toBe('Existing');
  });
});
