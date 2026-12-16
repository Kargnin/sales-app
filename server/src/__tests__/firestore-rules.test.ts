import { randomUUID } from 'node:crypto';
import { productSchema, type Product } from '@sales-app/shared';
import { getAuth } from 'firebase-admin/auth';
import { Timestamp } from 'firebase-admin/firestore';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../app.js';
import { config } from '../config.js';
import { db, firebaseApp } from '../db/connection.js';
import {
  createProduct,
  registerAdmin,
  registerSalesman,
  type Actor,
} from './helpers/fixtures.js';

// Only fixture setup uses the Admin SDK. Send emulator-issued ID tokens through
// Firestore's public API so every access under test evaluates the actual rules.
const docs = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${config.GCLOUD_PROJECT}/databases/(default)/documents`;
const auth = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;

async function signIn(uid: string, claims: Record<string, unknown>) {
  const token = await getAuth(firebaseApp).createCustomToken(uid, claims);
  const login = await fetch(
    `${auth}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, returnSecureToken: true }),
    },
  );
  expect(login.status).toBe(200);
  const { idToken, refreshToken } = await login.json();
  expect((await getAuth(firebaseApp).verifyIdToken(idToken)).uid).toBe(uid);
  return { headers: { Authorization: `Bearer ${idToken}` }, refreshToken };
}

// FND-05 owns provider sign-in and token exchange. Model its private Better
// Auth session document here, including Firestore's native timestamp.
async function grant(actor: Actor, role: 'admin' | 'salesman') {
  const session = db.collection('sessions').doc(randomUUID());
  await session.create({
    userId: actor.id,
    token: randomUUID(),
    expiresAt: Timestamp.fromMillis(Date.now() + 3_600_000),
  });
  const claims = {
    sid: session.id,
    tenantId: actor.tenantId,
    role,
    tokenVersion: 0,
  };
  return { session, claims, ...(await signIn(actor.id, claims)) };
}

describe('Firestore Security Rules', () => {
  let admin: Actor;
  let product: Product;
  let access: Awaited<ReturnType<typeof grant>>;
  let tenant: string;
  let path: string;
  const read = (headers = access.headers) =>
    fetch(`${docs}/${path}`, { headers });

  beforeEach(async () => {
    admin = await registerAdmin();
    product = productSchema.parse(await createProduct(admin));
    access = await grant(admin, 'admin');
    tenant = `tenants/${admin.tenantId}`;
    path = `${tenant}/activeProducts/${product.id}`;
  });

  it('publishes exactly the acknowledged Product on create and edit for both roles', async () => {
    const salesman = await grant(await registerSalesman(admin), 'salesman');
    expect((await db.doc(path).get()).data()).toEqual(product);
    expect((await read()).status).toBe(200);
    expect((await read(salesman.headers)).status).toBe(200);
    const edit = await request(app)
      .patch('/api/products/' + product.id)
      .set('Authorization', admin.token)
      .send({ expectedVersion: 1, sellingPrice: '20' })
      .expect(200);
    expect((await db.doc(path).get()).data()).toEqual(
      productSchema.parse(edit.body),
    );
    const result = await read(salesman.headers);
    expect(result.status).toBe(200);
    expect((await result.json()).fields.sellingPrice.stringValue).toBe('20.00');
  });

  it('denies unsigned requests and Firebase identities without a read grant', async () => {
    expect((await fetch(`${docs}/${path}`)).status).toBe(403);
    expect((await fetch(`${docs}/${tenant}/activeProducts`)).status).toBe(403);
    expect((await read((await signIn(admin.id, {})).headers)).status).toBe(403);
  });

  it('denies another Tenant, mismatched claims and a session belonging to someone else', async () => {
    const outsider = await grant(await registerAdmin(), 'admin');
    expect((await read(outsider.headers)).status).toBe(403);
    for (const invalid of [
      { sid: outsider.session.id },
      { sid: 'invalid/path' },
      { tenantId: outsider.claims.tenantId },
      { role: 'salesman' },
      { role: 'owner' },
    ]) {
      const { headers } = await signIn(admin.id, {
        ...access.claims,
        ...invalid,
      });
      expect((await read(headers)).status).toBe(403);
    }
  });

  it('denies the same and refreshed Firebase credentials after session revocation', async () => {
    expect((await read()).status).toBe(200);
    await access.session.delete();
    expect((await read()).status).toBe(403);
    const otherDevice = await grant(admin, 'admin');
    expect((await read(otherDevice.headers)).status).toBe(200);
    const refresh = await fetch(
      `${auth}/securetoken.googleapis.com/v1/token?key=demo`,
      {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: access.refreshToken,
        }),
      },
    );
    expect(refresh.status).toBe(200);
    const { id_token } = await refresh.json();
    expect((await getAuth(firebaseApp).verifyIdToken(id_token)).sid).toBe(
      access.claims.sid,
    );
    expect((await read({ Authorization: `Bearer ${id_token}` })).status).toBe(
      403,
    );
  });

  it.each([
    ['expired', { expiresAt: Timestamp.fromMillis(Date.now() - 1) }],
    [
      'malformed expiry',
      { expiresAt: new Date(Date.now() + 3600_000).toISOString() },
    ],
    ['empty token', { token: '' }],
  ] as const)('denies a session with %s', async (_, data) => {
    await access.session.update(data);
    expect((await read()).status).toBe(403);
  });

  it.each([
    { status: 'inactive' },
    { tokenVersion: 1 },
    { tenantId: randomUUID() },
    { id: randomUUID() },
    { role: 'salesman' },
  ])('rechecks membership on every read after %o', async (data) => {
    await db.doc(`memberships/${admin.id}`).update(data);
    expect((await read()).status).toBe(403);
  });

  it.each([
    { status: 'closing' },
    { status: 'closed' },
    { adminId: randomUUID() },
    { id: randomUUID() },
  ])('rechecks the Tenant and sole Admin after %o', async (data) => {
    await db.doc(tenant).update(data);
    expect((await read()).status).toBe(403);
  });

  it.each([
    { nameKey: 'soap' },
    { token: 'private' },
    { name: { email: 'private@example.test' } },
    { sellingPrice: 25.5 },
    { archivedAt: new Date().toISOString() },
    { id: randomUUID() },
    { tenantId: randomUUID() },
  ])('rejects an unsafe or stale projection with %o', async (data) => {
    await db.doc(path).update(data);
    expect((await read()).status).toBe(403);
  });

  it('denies private documents and even bounded collection and collection-group queries', async () => {
    const { headers } = access;
    for (const denied of [
      tenant,
      `memberships/${admin.id}`,
      access.session.path,
      `${tenant}/products/${product.id}`,
      `${tenant}/shops/${randomUUID()}`,
      `${tenant}/orders/${randomUUID()}`,
      `${tenant}/activeProducts`,
      `${tenant}/activeProducts?pageSize=1`,
    ]) {
      expect((await fetch(`${docs}/${denied}`, { headers })).status).toBe(403);
    }
    const query = await fetch(`${docs}:runQuery`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'activeProducts', allDescendants: true }],
          limit: 1,
        },
      }),
    });
    expect(query.status).toBe(403);
  });

  it('denies direct creates, edits, deletes and privilege escalation even with a live read grant', async () => {
    const { headers } = access;
    for (const target of [
      path,
      `${tenant}/activeProducts/${randomUUID()}`,
      `${tenant}/products/${product.id}`,
      `memberships/${admin.id}`,
      `memberships/${randomUUID()}`,
      access.session.path,
    ]) {
      const update = await fetch(`${docs}/${target}`, {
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
      (await fetch(`${docs}/${path}`, { headers, method: 'DELETE' })).status,
    ).toBe(403);
    expect((await db.doc(path).get()).data()).toEqual(product);
  });
});
