import { randomUUID } from 'node:crypto';
import { describe, beforeAll, it, expect } from 'vitest';
import request from 'supertest';
import {
  registerAdmin,
  registerSalesman,
  createProduct,
  createShop,
  missingEvidence,
  shopInput,
  orderBody,
  type Actor,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';
import { tenantRef } from '../db/schema.js';

describe('Shop registration, review and Visit Sessions', () => {
  let admin: Actor, salesman: Actor, teammate: Actor, outsider: Actor;
  let shopId: string, productId: string;
  beforeAll(async () => {
    admin = await registerAdmin();
    salesman = await registerSalesman(admin);
    teammate = await registerSalesman(admin);
    outsider = await registerSalesman(await registerAdmin());
    shopId = (await createShop(admin)).id;
    productId = (await createProduct(admin)).id;
  });
  const checkIn = (who: Actor, id: string) =>
    request(app)
      .post('/api/visits')
      .set('Cookie', who.cookie)
      .send({ submissionId: randomUUID(), shopId: id, ...missingEvidence });
  const approve = (who: Actor, id: string) =>
    request(app)
      .post('/api/shops/' + id + '/approve')
      .set('Cookie', who.cookie)
      .send({ submissionId: randomUUID(), expectedVersion: 1 });

  it('starts an Admin Shop approved but untrusted', async () => {
    const created = await createShop(admin);
    expect(created).toMatchObject({
      approvalStatus: 'approved',
      registeredByUserId: admin.id,
      archivedAt: null,
    });
    expect(created.referenceLocation.trustStatus).toBe('untrusted');
  });
  it('keeps pending submissions visible to the Salesman registrant and Admin only', async () => {
    const created = await createShop(salesman);
    expect(created).toMatchObject({
      approvalStatus: 'pending_approval',
      registeredByUserId: salesman.id,
    });
    for (const actor of [admin, salesman]) {
      const list = await request(app)
        .get(actor === admin ? '/api/shops' : '/api/shops/submissions')
        .set('Cookie', actor.cookie)
        .expect(200);
      expect(list.body.shops).toContainEqual(
        expect.objectContaining({ id: created.id }),
      );
    }
    const available = await request(app)
      .get('/api/shops')
      .set('Cookie', salesman.cookie)
      .expect(200);
    expect(available.body.shops).not.toContainEqual(
      expect.objectContaining({ id: created.id }),
    );
    await request(app)
      .get('/api/shops/' + created.id)
      .set('Cookie', teammate.cookie)
      .expect(404);
    const page = await request(app)
      .get('/api/shops?page=1')
      .set('Cookie', teammate.cookie)
      .expect(200);
    expect(page.body.shops).not.toContainEqual(
      expect.objectContaining({ id: created.id }),
    );
  });
  it.each([
    { referenceLocation: undefined },
    { tenantId: 'forged' },
    { approvalStatus: 'approved' },
    {
      referenceLocation: {
        ...shopInput.referenceLocation,
        trustStatus: 'trusted',
      },
    },
    { registeredByUserId: 'forged' },
  ])(
    'rejects missing evidence or injected Shop attributes %o',
    async (fields) => {
      await request(app)
        .post('/api/shops')
        .set('Cookie', salesman.cookie)
        .send({ submissionId: randomUUID(), ...shopInput, ...fields })
        .expect(400);
    },
  );
  it('identifies nested fields when a reference proposal is invalid', async () => {
    const { body } = await request(app)
      .post('/api/shops')
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        ...shopInput,
        referenceLocation: { ...shopInput.referenceLocation, latitude: 95 },
      })
      .expect(400);
    expect(body.fields['referenceLocation.latitude']).toHaveLength(1);
  });
  it('limits approval to the Admin and makes the Shop available to all Salesmen', async () => {
    const pending = await createShop(salesman);
    await approve(salesman, pending.id).expect(403);
    const { body } = await approve(admin, pending.id).expect(200);
    expect(body.approvalStatus).toBe('approved');
    expect(body.referenceLocation.trustStatus).toBe('untrusted');
    await approve(admin, pending.id).expect(409);
    await checkIn(teammate, pending.id).expect(201);
  });
  it.each(['pending', 'rejected', 'archived'])(
    'blocks Visits and Orders for a %s Shop',
    async (state) => {
      const shop = await createShop(state === 'archived' ? admin : salesman);
      if (state === 'rejected')
        await request(app)
          .post('/api/shops/' + shop.id + '/reject')
          .set('Cookie', admin.cookie)
          .send({
            submissionId: randomUUID(),
            expectedVersion: 1,
            reason: 'Wrong location',
          })
          .expect(200);
      if (state === 'archived')
        await request(app)
          .post('/api/shops/' + shop.id + '/archive')
          .set('Cookie', admin.cookie)
          .send({ submissionId: randomUUID(), expectedVersion: 1 })
          .expect(200);
      await checkIn(salesman, shop.id).expect(409);
      await request(app)
        .post('/api/orders')
        .set('Cookie', salesman.cookie)
        .send(orderBody(shop.id, productId))
        .expect(409);
    },
  );
  it('never accepts an asserted verification, a local photo URI or one raw coordinate pair as evidence', async () => {
    for (const fields of [
      { gpsVerified: true },
      { photoUrl: 'file:///photo.jpg' },
      { latitude: 1, longitude: 2 },
    ]) {
      await request(app)
        .post('/api/visits')
        .set('Cookie', salesman.cookie)
        .send({
          submissionId: randomUUID(),
          shopId,
          ...missingEvidence,
          ...fields,
        })
        .expect(400);
    }
  });
  it('restricts Visit check-ins to a same-Tenant Salesman', async () => {
    await checkIn(admin, shopId).expect(403);
    await checkIn(outsider, shopId).expect(404);
  });
  it('submits missing evidence for review against the exact Shop revision', async () => {
    const shop = await createShop(admin);
    const { body } = await checkIn(salesman, shop.id).expect(201);
    expect(body).toMatchObject({
      salesmanId: salesman.id,
      shopId: shop.id,
      referenceLocationRevisionId: shop.referenceLocation.id,
      sessionStatus: 'active',
      reviewStatus: 'review_required',
      hadLivePhoto: false,
      missingPhotoReason: missingEvidence.photo.reason,
      readingCount: 0,
      timeoutMinutes: 30,
    });
    expect(body.failureReasons).toEqual([
      'missing_readings',
      'missing_photo',
      'untrusted_shop',
    ]);
    expect(Date.parse(body.expiresAt) - Date.parse(body.startedAt)).toBe(
      1800000,
    );
    const edited = await request(app)
      .patch('/api/shops/' + shop.id)
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        expectedVersion: 1,
        referenceLocation: { ...shopInput.referenceLocation, latitude: 18 },
      })
      .expect(200);
    const historic = (
      await tenantRef(admin.tenantId).collection('visits').doc(body.id).get()
    ).data()!;
    expect(historic.referenceLocationRevisionId).toBe(
      shop.referenceLocation.id,
    );
    expect(historic.referenceLocationRevisionId).not.toBe(
      edited.body.referenceLocation.id,
    );
  });
  it('paginates Visit summaries by Shop name without exposing raw evidence', async () => {
    const shop = await createShop(admin, 'Kirana shop');
    const { body: visit } = await checkIn(salesman, shop.id).expect(201);
    const { body } = await request(app)
      .get('/api/visits')
      .query({ shopName: shop.name })
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(body.visits).toHaveLength(1);
    expect(body.visits[0].id).toBe(visit.id);
    expect(body.visits[0]).not.toHaveProperty('readings');
    expect(body.visits[0]).not.toHaveProperty('failureReasons');
  });
  it('limits reads to the Admin and visiting Salesman', async () => {
    const { body: visit } = await checkIn(salesman, shopId).expect(201);
    for (const actor of [admin, salesman, teammate, outsider]) {
      const { body } = await request(app)
        .get('/api/visits?shopId=' + shopId + '&page=1')
        .set('Cookie', actor.cookie)
        .expect(200);
      const allowed = actor === admin || actor === salesman;
      expect(body.pagination.totalCount).toBe(allowed ? 1 : 0);
      expect(body.visits).toHaveLength(allowed ? 1 : 0);
      if (allowed) expect(body.visits[0].id).toBe(visit.id);
    }
  });
  it('prevents overlapping Sessions and applies a changed timeout only on the next start', async () => {
    const shop = await createShop(admin);
    const initial = await checkIn(salesman, shop.id).expect(201);
    await checkIn(teammate, shop.id).expect(409);
    await request(app)
      .patch('/api/tenant/settings')
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), visitSessionTimeoutMinutes: 5 })
      .expect(200, { visitSessionTimeoutMinutes: 5 });
    const ref = tenantRef(admin.tenantId)
      .collection('visits')
      .doc(initial.body.id);
    expect((await ref.get()).data()).toMatchObject({
      timeoutMinutes: 30,
      expiresAt: initial.body.expiresAt,
    });
    await ref.update({
      startedAt: new Date(Date.now() - 31 * 60000).toISOString(),
      expiresAt: new Date(Date.now() - 60000).toISOString(),
    });
    const second = await checkIn(teammate, shop.id).expect(201);
    expect(second.body.timeoutMinutes).toBe(5);
    expect(
      Date.parse(second.body.expiresAt) - Date.parse(second.body.startedAt),
    ).toBe(5 * 60000);
    const previous = (await ref.get()).data()!;
    expect(previous).toMatchObject({
      sessionStatus: 'expired',
      timeoutMinutes: 30,
    });
    expect(previous.endedAt).toEqual(previous.expiresAt);
  });
});
