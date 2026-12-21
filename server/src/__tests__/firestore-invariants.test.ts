import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { app } from './helpers/http.js';
import { db } from '../db/connection.js';
import {
  identityKey,
  memberships,
  products,
  shops,
  tenantRef,
} from '../db/schema.js';
import {
  type Actor,
  createShop,
  missingEvidence,
  registerAdmin,
  registerSalesman,
  shopInput,
  signIn,
} from './helpers/fixtures.js';

describe('Firestore command invariants', () => {
  let admin: Actor;
  let first: Actor;
  let second: Actor;

  beforeAll(async () => {
    admin = await registerAdmin();
    [first, second] = await Promise.all([
      registerSalesman(admin),
      registerSalesman(admin),
    ]);
  });

  it('reserves a normalized email once and rolls back the losing signup', async () => {
    const email = randomUUID() + '@example.org';
    const businessName = randomUUID();
    const firstCookie = await signIn(email.toUpperCase());
    const secondCookie = await signIn(email);
    const register = (cookie: string) =>
      request(app).post('/auth/register').set('Cookie', cookie).send({
        businessName,
        username: randomUUID(),
      });
    const responses = await Promise.all([
      register(firstCookie),
      register(secondCookie),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    const tenants = await db
      .collection('tenants')
      .where('name', '==', businessName)
      .get();
    const users = await memberships.where('email', '==', email).get();
    expect(tenants.size).toBe(1);
    expect(users.size).toBe(1);
    expect(tenants.docs[0].data().adminId).toBe(users.docs[0].id);
    expect(users.docs[0].data().tenantId).toBe(tenants.docs[0].id);
  });

  it('keeps one active Admin when team changes are attempted concurrently', async () => {
    const update = (user: Actor, fields: object) =>
      request(app)
        .patch('/api/users/' + user.id)
        .set('Cookie', admin.cookie)
        .send({ submissionId: randomUUID(), ...fields });
    const replies = await Promise.all([
      update(first, { role: 'admin' }),
      update(second, { role: 'admin' }),
      update(admin, { status: 'inactive' }),
    ]);
    expect(replies.map((r) => r.status)).toEqual([400, 400, 400]);
    const team = await memberships
      .where('tenantId', '==', admin.tenantId)
      .get();
    const admins = team.docs
      .map((d) => d.data())
      .filter((user) => user.role === 'admin');
    expect(admins).toEqual([
      expect.objectContaining({ id: admin.id, status: 'active' }),
    ]);
  });

  it('coalesces duplicate registrations, edits and reviews while checking the current Shop on retry', async () => {
    const tenant = tenantRef(first.tenantId);
    const submissionId = randomUUID();
    const create = (actor: Actor, fields = {}) =>
      request(app)
        .post('/api/shops')
        .set('Cookie', actor.cookie)
        .send({ submissionId, ...shopInput, ...fields });
    const [{ body: shop }, retry] = await Promise.all([
      create(first).expect(201),
      create(first).expect(201),
    ]);
    expect(retry.body).toEqual(shop);
    const receipt = await tenant
      .collection('commandReceipts')
      .doc(submissionId)
      .get();
    expect(receipt.get('result')).toEqual({ id: shop.id });
    await create(first, { name: 'Different Shop' }).expect(409);
    await create(second).expect(409);

    const path = '/api/shops/' + shop.id;
    const review = { submissionId: randomUUID(), expectedVersion: 1 };
    const approve = () =>
      request(app)
        .post(path + '/approve')
        .set('Cookie', admin.cookie)
        .send(review);
    const approved = await approve().expect(200);
    await approve().expect(200, approved.body);
    await request(app)
      .post(path + '/reject')
      .set('Cookie', admin.cookie)
      .send({ ...review, reason: 'Wrong address' })
      .expect(409);
    const edit = {
      submissionId: randomUUID(),
      expectedVersion: 2,
      referenceLocation: { ...shopInput.referenceLocation, latitude: 21 },
    };
    const update = () =>
      request(app).patch(path).set('Cookie', admin.cookie).send(edit);
    const updated = await update().expect(200);
    await update().expect(200, updated.body);
    await create(first).expect(201, updated.body);
    for (const [collection, field, count] of [
      ['shopReferenceLocationRevisions', 'shopId', 2],
      ['notifications', 'relatedEntityId', 2],
      ['auditLogs', 'entityId', 3],
    ] as const) {
      const events = await tenant
        .collection(collection)
        .where(field, '==', shop.id)
        .get();
      expect(events.size).toBe(count);
    }
    await shops(admin.tenantId).doc(shop.id).update({
      archivedAt: new Date().toISOString(),
      archivedByUserId: admin.id,
    });
    await create(first).expect(404);
  });

  it('commits one Shop decision, audit event and notification even under contention', async () => {
    const shop = await createShop(first);
    const reviews = await Promise.all([
      request(app)
        .post(`/api/shops/${shop.id}/approve`)
        .set('Cookie', admin.cookie)
        .send({ submissionId: randomUUID(), expectedVersion: shop.version }),
      request(app)
        .post(`/api/shops/${shop.id}/reject`)
        .set('Cookie', admin.cookie)
        .send({
          submissionId: randomUUID(),
          expectedVersion: shop.version,
          reason: 'Address needs correction',
        }),
    ]);
    expect(reviews.map((r) => r.status).sort()).toEqual([200, 409]);
    const tenant = tenantRef(admin.tenantId);
    const saved = (await shops(admin.tenantId).doc(shop.id).get()).data()!;
    expect(saved.approvalStatus).toBe(
      reviews.find((r) => r.status === 200)?.body.approvalStatus,
    );
    expect(saved.version).toBe(shop.version + 1);
    const audit = await tenant
      .collection('auditLogs')
      .where('entityId', '==', shop.id)
      .get();
    const decisions = audit.docs
      .map((d) => d.data().eventType)
      .filter((value) => ['approved', 'rejected'].includes(value));
    expect(decisions).toEqual([saved.approvalStatus]);
    const notices = await tenant
      .collection('notifications')
      .where('relatedEntityId', '==', shop.id)
      .get();
    expect(
      notices.docs.filter((d) => d.data().userId === first.id),
    ).toHaveLength(1);
  });

  it('starts one Visit and preserves its location revision across a Shop edit', async () => {
    const shop = await createShop(admin);
    const start = (user: Actor) =>
      request(app)
        .post('/api/visits')
        .set('Cookie', user.cookie)
        .send({
          submissionId: randomUUID(),
          shopId: shop.id,
          ...missingEvidence,
        });
    const starts = await Promise.all([start(first), start(second)]);
    expect(starts.map((r) => r.status).sort()).toEqual([201, 409]);

    const change = await request(app)
      .patch('/api/shops/' + shop.id)
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        expectedVersion: shop.version,
        referenceLocation: {
          source: 'manual',
          latitude: 20.2,
          longitude: 74.5,
        },
      })
      .expect(200);
    const current = change.body.referenceLocation;
    expect(current).toMatchObject({
      revisionNumber: 2,
      trustStatus: 'untrusted',
    });
    const tenant = tenantRef(admin.tenantId);
    const sessions = await tenant
      .collection('visits')
      .where('shopId', '==', shop.id)
      .get();
    expect(sessions.size).toBe(1);
    expect(sessions.docs[0].data()).toMatchObject({
      referenceLocationRevisionId: shop.referenceLocation.id,
      sessionStatus: 'active',
      reviewStatus: 'review_required',
    });
    expect(current.id).not.toBe(shop.referenceLocation.id);
    const original = await tenant
      .collection('shopReferenceLocationRevisions')
      .doc(shop.referenceLocation.id)
      .get();
    expect(original.data()).toMatchObject({
      shopId: shop.id,
      revisionNumber: 1,
    });
    const lock = await tenant.collection('activeVisits').doc(shop.id).get();
    expect(lock.data()?.visitId).toBe(sessions.docs[0].id);
  });

  it('rejects attempts to borrow or self-confirm a location revision', async () => {
    const shop = await createShop(admin);
    const other = await createShop(admin);
    for (const fields of [
      { currentReferenceLocationRevisionId: other.referenceLocation.id },
      {
        referenceLocation: {
          source: 'manual',
          latitude: 20,
          longitude: 74,
          trustStatus: 'trusted',
        },
      },
    ]) {
      await request(app)
        .patch('/api/shops/' + shop.id)
        .set('Cookie', admin.cookie)
        .send({
          submissionId: randomUUID(),
          expectedVersion: shop.version,
          ...fields,
        })
        .expect(400);
    }
    expect(
      (await shops(admin.tenantId).doc(shop.id).get()).data(),
    ).toMatchObject({
      version: shop.version,
      currentReferenceLocationRevisionId: shop.referenceLocation.id,
      referenceLocation: { trustStatus: 'untrusted' },
    });
  });

  it('reserves one active Product name across simultaneous normalized creates', async () => {
    const create = (name: string) =>
      request(app)
        .post('/api/products')
        .set('Cookie', admin.cookie)
        .send({ submissionId: randomUUID(), name, sellingPrice: '12.50' });
    const replies = await Promise.all([create('Soap'), create(' SOAP ')]);
    expect(replies.map((r) => r.status).sort()).toEqual([201, 409]);
    const catalog = await products(admin.tenantId).get();
    expect(catalog.size).toBe(1);
    const reservation = await tenantRef(admin.tenantId)
      .collection('productNames')
      .doc(identityKey('Soap'))
      .get();
    expect(reservation.data()?.productId).toBe(catalog.docs[0].id);
  });
});
