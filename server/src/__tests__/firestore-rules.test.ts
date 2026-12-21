import { randomUUID } from 'node:crypto';
import { productSchema, type Product } from '@sales-app/shared';
import { getAuth } from 'firebase-admin/auth';
import { Timestamp } from 'firebase-admin/firestore';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from './helpers/http.js';
import { config } from '../config.js';
import { db, firebaseApp } from '../db/connection.js';
import { eraseMember } from '../services/identity-erasure.service.js';
import {
  createProduct,
  createShop,
  missingEvidence,
  registerAdmin,
  registerSalesman,
  signIn,
  type Actor,
} from './helpers/fixtures.js';

// Only fixture setup uses the Admin SDK. Send emulator-issued ID tokens through
// Firestore's public API so every access under test evaluates the actual rules.
const docs = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${config.GCLOUD_PROJECT}/databases/(default)/documents`;
const auth = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;

async function exchange(uid: string, token: string) {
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
  const claims = await getAuth(firebaseApp).verifyIdToken(idToken);
  expect(claims.uid).toBe(uid);
  return {
    headers: { Authorization: `Bearer ${idToken}` },
    refreshToken,
    claims,
  };
}

// Issue inconsistent claims only in negative rules tests. Positive grants
// always come from the same live Better Auth session as the API calls.
async function invalidGrant(uid: string, claims: Record<string, unknown>) {
  const token = await getAuth(firebaseApp).createCustomToken(uid, claims);
  return exchange(uid, token);
}

async function grant(actor: Actor, cookie = actor.cookie) {
  const { body } = await request(app)
    .post('/auth/firebase-token')
    .set('Cookie', cookie)
    .send({})
    .expect(200);
  const { headers, refreshToken, claims } = await exchange(
    actor.id,
    body.token,
  );
  const { sid, tenantId, role, tokenVersion } = claims;
  const session = db.collection('sessions').doc(sid);
  return {
    session,
    headers,
    refreshToken,
    claims: { sid, tenantId, role, tokenVersion },
  };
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
    access = await grant(admin);
    expect(access.session.id).toBe(admin.sessionId);
    tenant = `tenants/${admin.tenantId}`;
    path = `${tenant}/activeProducts/${product.id}`;
  });

  it('publishes exactly the acknowledged Product on create and edit for both roles', async () => {
    const salesman = await grant(await registerSalesman(admin));
    expect((await db.doc(path).get()).data()).toEqual(product);
    expect((await read()).status).toBe(200);
    expect((await read(salesman.headers)).status).toBe(200);
    const submissionId = randomUUID();
    const edit = await request(app)
      .patch('/api/products/' + product.id)
      .set('Cookie', admin.cookie)
      .send({
        submissionId,
        expectedVersion: 1,
        sellingPrice: '20',
      })
      .expect(200);
    expect((await db.doc(path).get()).data()).toEqual(
      productSchema.parse(edit.body),
    );
    const result = await read(salesman.headers);
    expect(result.status).toBe(200);
    expect((await result.json()).fields.sellingPrice.stringValue).toBe('20.00');
    const receipt = `${tenant}/commandReceipts/${submissionId}`;
    expect((await db.doc(receipt).get()).exists).toBe(true);
    for (const headers of [access.headers, salesman.headers])
      expect((await fetch(`${docs}/${receipt}`, { headers })).status).toBe(403);
    expect(
      (
        await fetch(`${docs}/${receipt}`, {
          headers: access.headers,
          method: 'DELETE',
        })
      ).status,
    ).toBe(403);
  });

  it('removes the SDK projection for both roles during archive and republishes only the restored version', async () => {
    const salesman = await grant(await registerSalesman(admin));
    const transition = (action: string, expectedVersion: number) =>
      request(app)
        .post('/api/products/' + product.id + '/' + action)
        .set('Cookie', admin.cookie)
        .send({ submissionId: randomUUID(), expectedVersion })
        .expect(200);
    await transition('archive', 1);
    expect((await db.doc(path).get()).exists).toBe(false);
    for (const headers of [access.headers, salesman.headers]) {
      expect((await read(headers)).status).toBe(403);
      expect(
        (await fetch(`${docs}/${tenant}/products/${product.id}`, { headers }))
          .status,
      ).toBe(403);
    }
    const { body } = await transition('restore', 2);
    expect((await db.doc(path).get()).data()).toEqual(
      productSchema.parse(body),
    );
    for (const headers of [access.headers, salesman.headers]) {
      const result = await read(headers);
      expect(result.status).toBe(200);
      expect((await result.json()).fields.version.integerValue).toBe('3');
    }
  });

  it('denies unsigned requests and Firebase identities without a read grant', async () => {
    expect((await fetch(`${docs}/${path}`)).status).toBe(403);
    expect((await fetch(`${docs}/${tenant}/activeProducts`)).status).toBe(403);
    expect(
      (await read((await invalidGrant(admin.id, {})).headers)).status,
    ).toBe(403);
  });

  it('denies both roles access to retention controls, receipts and private records', async () => {
    const salesman = await registerSalesman(admin);
    const seller = await grant(salesman);
    for (const target of [
      'sealedRecords/' + 'a'.repeat(64),
      'documensoPurgeRequests/' + randomUUID(),
      tenant + '/orderSignatures/' + randomUUID(),
      'retentionControl/restore',
      'retentionJobs/member_' + admin.tenantId + '_' + salesman.id,
      'retentionReceipts/member_' + admin.tenantId + '_' + salesman.id,
      tenant + '/formerMembers/' + salesman.id,
    ]) {
      for (const headers of [access.headers, seller.headers]) {
        expect((await fetch(docs + '/' + target, { headers })).status).toBe(
          403,
        );
        const write = await fetch(docs + '/' + target, {
          method: 'PATCH',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fields: { legalHold: { booleanValue: false } },
          }),
        });
        expect(write.status).toBe(403);
      }
    }
  });

  it('immediately denies the live Firebase grant then removes only the offboarded UID', async () => {
    const salesman = await registerSalesman(admin);
    const seller = await grant(salesman);
    const firebase = getAuth(firebaseApp);
    expect((await read(seller.headers)).status).toBe(200);
    await request(app)
      .post('/api/users/' + salesman.id + '/offboard')
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), confirm: true })
      .expect(200);
    expect((await read(seller.headers)).status).toBe(403);
    expect((await firebase.getUser(salesman.id)).uid).toBe(salesman.id);
    expect(
      await eraseMember(
        admin.tenantId,
        salesman.id,
        new Date().toISOString(),
        false,
      ),
    ).toBe(true);
    await expect(firebase.getUser(salesman.id)).rejects.toMatchObject({
      code: 'auth/user-not-found',
    });
    expect((await read(seller.headers)).status).toBe(403);
    expect((await read()).status).toBe(200);
    expect((await firebase.getUser(admin.id)).uid).toBe(admin.id);
  });

  it('does not restore either role’s old Firebase access after cancelling closure', async () => {
    const salesman = await registerSalesman(admin);
    const seller = await grant(salesman);
    const { body } = await request(app)
      .post('/api/tenant/closure')
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), confirm: true })
      .expect(200);
    for (const { headers } of [access, seller])
      expect((await read(headers)).status).toBe(403);
    const cookie = await signIn(admin.email);
    await request(app)
      .post('/api/tenant/closure/cancel')
      .set('Cookie', cookie)
      .send({ submissionId: randomUUID(), closureId: body.closureId })
      .expect(200);
    for (const { headers } of [access, seller])
      expect((await read(headers)).status).toBe(403);
    expect((await read((await grant(admin, cookie)).headers)).status).toBe(200);
  });

  it('denies another Tenant, mismatched claims and a session belonging to someone else', async () => {
    const outsider = await grant(await registerAdmin());
    expect((await read(outsider.headers)).status).toBe(403);
    for (const invalid of [
      { sid: outsider.session.id },
      { sid: 'invalid/path' },
      { tenantId: outsider.claims.tenantId },
      { role: 'salesman' },
      { role: 'owner' },
    ]) {
      const { headers } = await invalidGrant(admin.id, {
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
    const otherDevice = await grant(admin, await signIn(admin.email));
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
    { pendingActivation: true },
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

  it('keeps the Shop lock, Visit and receipt server-only even for the visiting Salesman', async () => {
    const seller = await registerSalesman(admin);
    const { headers } = await grant(seller);
    const { id: shopId } = await createShop(admin);
    const submissionId = randomUUID();
    const { body: visit } = await request(app)
      .post('/api/visits')
      .set('Cookie', seller.cookie)
      .send({ ...missingEvidence, shopId, submissionId })
      .expect(201);
    for (const document of [
      `activeVisits/${shopId}`,
      `visits/${visit.id}`,
      `commandReceipts/${submissionId}`,
    ]) {
      const url = `${docs}/${tenant}/${document}`;
      expect((await fetch(url, { headers })).status).toBe(403);
      expect((await fetch(url, { headers, method: 'DELETE' })).status).toBe(
        403,
      );
    }
  });

  it('denies private documents and even bounded collection and collection-group queries', async () => {
    const { headers } = access;
    for (const denied of [
      tenant,
      `memberships/${admin.id}`,
      `users/${admin.id}`,
      access.session.path,
      `${tenant}/products/${product.id}`,
      `${tenant}/shops/${randomUUID()}`,
      `${tenant}/shopReferenceLocationRevisions/${randomUUID()}`,
      `${tenant}/auditLogs/${randomUUID()}`,
      `${tenant}/auditLogs?pageSize=1`,
      `${tenant}/shopNoticeOutbox/${randomUUID()}`,
      `${tenant}/notifications/${randomUUID()}`,
      `${tenant}/notifications?pageSize=1`,
      `${tenant}/visits/${randomUUID()}`,
      `${tenant}/visitPhotos/${randomUUID()}`,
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
      `${tenant}/visitPhotos/${randomUUID()}`,
      `${tenant}/commandReceipts/${randomUUID()}`,
      `${tenant}/shops/${randomUUID()}`,
      `${tenant}/shopReferenceLocationRevisions/${randomUUID()}`,
      `${tenant}/auditLogs/${randomUUID()}`,
      `${tenant}/shopNoticeOutbox/${randomUUID()}`,
      `${tenant}/notifications/${randomUUID()}`,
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
