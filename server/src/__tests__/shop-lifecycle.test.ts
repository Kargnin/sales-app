import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { tenantRef } from '../db/schema.js';
import { orderDetail } from '../services/order.service.js';
import { recordPayment } from '../services/order-finance.service.js';
import {
  type Actor,
  createOrder,
  createProduct,
  createShop,
  missingEvidence,
  registerAdmin,
  registerSalesman,
  session,
  shopInput,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';

describe('Shop lifecycle', () => {
  let admin: Actor, registrant: Actor, teammate: Actor, outsider: Actor;
  beforeAll(async () => {
    admin = await registerAdmin();
    registrant = await registerSalesman(admin);
    teammate = await registerSalesman(admin);
    outsider = await registerAdmin();
  });

  const path = (id: string) => '/api/shops/' + id;
  const command = (expectedVersion: number) => ({
    submissionId: randomUUID(),
    expectedVersion,
  });
  const act = (actor: Actor, id: string, action: string, body: object) =>
    request(app)
      .post(path(id) + '/' + action)
      .set('Cookie', actor.cookie)
      .send(body);
  async function history(id: string) {
    const rows = await tenantRef(admin.tenantId)
      .collection('auditLogs')
      .where('entityId', '==', id)
      .get();
    return rows.docs
      .map((row) => row.data())
      .sort((a, b) => a.version - b.version);
  }

  const device = {
    source: 'device_current',
    latitude: 19,
    longitude: 73,
    requestedAccuracy: 'highest',
    reportedHorizontalAccuracyM: 30,
    permissionPrecision: 'precise',
    mockedSignal: 'not_mocked',
    fixTime: new Date().toISOString(),
  };
  const propose = async (actor: Actor, referenceLocation: object) =>
    (
      await request(app)
        .post('/api/shops')
        .set('Cookie', actor.cookie)
        .send({
          submissionId: randomUUID(),
          ...shopInput,
          addressLine: null,
          referenceLocation,
        })
        .expect(201)
    ).body;
  const confirm = 'reference-location/confirm';

  it('only lets the Admin confirm the reviewed, current location once, independently of approval', async () => {
    const shop = await propose(registrant, device);
    const { id, currentReferenceLocationRevisionId: revisionId } = shop;
    const input = {
      ...command(1),
      expectedReferenceLocationRevisionId: revisionId,
    };
    expect(shop.referenceLocation).toMatchObject({
      ...device,
      proposedByUserId: registrant.id,
      confirmationStatus: 'pending',
      trustStatus: 'untrusted',
    });
    await act(registrant, id, confirm, input).expect(403);
    await act(outsider, id, confirm, input).expect(404);
    await act(admin, id, confirm, command(1)).expect(400);
    await act(admin, id, confirm, { ...input, trustStatus: 'trusted' }).expect(
      400,
    );
    await act(admin, id, confirm, {
      ...input,
      expectedReferenceLocationRevisionId: randomUUID(),
    }).expect(409);
    const submit = () => act(admin, id, confirm, input).expect(200);
    const [{ body }, retry] = await Promise.all([submit(), submit()]);
    expect(retry.body).toEqual(body);
    expect(body).toMatchObject({
      version: 2,
      approvalStatus: 'pending_approval',
      currentReferenceLocationRevisionId: revisionId,
      referenceLocation: {
        ...shop.referenceLocation,
        confirmationStatus: 'confirmed',
        confirmedByUserId: admin.id,
        confirmedAt: body.updatedAt,
        trustStatus: 'trusted',
      },
    });
    await act(admin, id, confirm, { ...input, ...command(2) }).expect(409);
    const { body: approved } = await act(
      admin,
      id,
      'approve',
      command(2),
    ).expect(200);
    expect(approved.referenceLocation).toEqual(body.referenceLocation);
    const { body: review } = await request(app)
      .get(path(id) + '/review')
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(review.history).toMatchObject([
      { eventType: 'approved' },
      { eventType: 'location_confirmed', actorUserId: admin.id, version: 2 },
      { eventType: 'pending_approval' },
    ]);
    const notices = await tenantRef(admin.tenantId)
      .collection('notifications')
      .where('relatedEntityId', '==', id)
      .get();
    expect(notices.size).toBe(2);
  });

  it.each([
    shopInput.referenceLocation,
    { ...shopInput.referenceLocation, source: 'geocoded' },
    { ...device, permissionPrecision: 'approximate' },
    { ...device, mockedSignal: 'mocked' },
    { ...device, mockedSignal: 'unknown' },
    { ...device, reportedHorizontalAccuracyM: 30.1 },
  ])(
    'keeps a confirmed but ineligible reference untrusted: %o',
    async (proposal) => {
      const shop = await propose(admin, proposal);
      const { body } = await act(admin, shop.id, confirm, {
        ...command(1),
        expectedReferenceLocationRevisionId:
          shop.currentReferenceLocationRevisionId,
      }).expect(200);
      expect(body.referenceLocation).toMatchObject({
        ...proposal,
        confirmationStatus: 'confirmed',
        trustStatus: 'untrusted',
        confirmedByUserId: admin.id,
      });
    },
  );

  it('rejects a location when the reviewed details differ from the recorded evidence', async () => {
    const shop = await propose(admin, { ...device, mockedSignal: 'unknown' });
    const ref = tenantRef(admin.tenantId).collection('shops').doc(shop.id);
    await ref.update({ 'referenceLocation.mockedSignal': 'not_mocked' });
    await act(admin, shop.id, confirm, {
      ...command(1),
      expectedReferenceLocationRevisionId:
        shop.currentReferenceLocationRevisionId,
    }).expect(409);
    expect((await ref.get()).get('referenceLocation.trustStatus')).toBe(
      'untrusted',
    );
    expect(await history(shop.id)).toHaveLength(1);
  });

  it('requires fresh confirmation on replacement and preserves Visit, proposal and decision history', async () => {
    const shop = await propose(admin, { ...device, requestedAccuracy: 'high' });
    const { id, currentReferenceLocationRevisionId: revisionId } = shop;
    const input = {
      ...command(1),
      expectedReferenceLocationRevisionId: revisionId,
    };
    const { body: confirmed } = await act(admin, id, confirm, input).expect(
      200,
    );
    expect(confirmed.referenceLocation.trustStatus).toBe('trusted');
    const { body: visit } = await request(app)
      .post('/api/visits')
      .set('Cookie', registrant.cookie)
      .send({ submissionId: randomUUID(), shopId: id, ...missingEvidence })
      .expect(201);
    const { body: replacement } = await request(app)
      .patch(path(id))
      .set('Cookie', admin.cookie)
      .send({ ...command(2), referenceLocation: device })
      .expect(200);
    expect(replacement.currentReferenceLocationRevisionId).not.toBe(revisionId);
    expect(replacement.referenceLocation).toMatchObject({
      ...device,
      revisionNumber: 2,
      confirmationStatus: 'pending',
      confirmedByUserId: null,
      confirmedAt: null,
      trustStatus: 'untrusted',
    });
    await act(admin, id, confirm, input).expect(200, replacement);
    const stale = await act(admin, id, confirm, {
      ...input,
      ...command(3),
    }).expect(409);
    expect(stale.body.current).toEqual(replacement);
    await act(admin, id, 'archive', command(3)).expect(200);
    await act(admin, id, confirm, {
      ...command(4),
      expectedReferenceLocationRevisionId:
        replacement.currentReferenceLocationRevisionId,
    }).expect(409);
    const tenant = tenantRef(admin.tenantId);
    const original = await tenant
      .collection('shopReferenceLocationRevisions')
      .doc(revisionId)
      .get();
    expect(original.data()).toEqual(shop.referenceLocation);
    const historic = await tenant.collection('visits').doc(visit.id).get();
    expect(historic.get('referenceLocationRevisionId')).toBe(revisionId);
    expect((await history(id))[1]).toMatchObject({
      eventType: 'location_confirmed',
      referenceLocationRevisionId: revisionId,
      trustStatus: 'trusted',
      trustPolicyVersion: 1,
      actorUserId: admin.id,
      createdAt: confirmed.referenceLocation.confirmedAt,
    });
  });

  it('keeps the same Shop and review history across correction, explicit resubmission and approval', async () => {
    const original = await createShop(registrant);
    const { id } = original;
    const reason = 'Incorrect address';
    await act(registrant, id, 'resubmit', command(1)).expect(409);
    await act(admin, id, 'reject', { ...command(1), reason }).expect(200);
    await act(admin, id, 'approve', command(2)).expect(409);
    await act(admin, id, 'resubmit', command(2)).expect(403);
    await act(teammate, id, 'resubmit', command(2)).expect(404);
    await request(app)
      .patch(path(id))
      .set('Cookie', teammate.cookie)
      .send({ ...command(2), addressLine: 'Changed' })
      .expect(404);

    const addressLine = '12 Main Street';
    const { body: corrected } = await request(app)
      .patch(path(id))
      .set('Cookie', registrant.cookie)
      .send({ ...command(2), addressLine })
      .expect(200);
    expect(corrected).toMatchObject({ approvalStatus: 'rejected', version: 3 });
    const stale = await act(registrant, id, 'resubmit', command(2)).expect(409);
    expect(stale.body.current).toEqual(corrected);
    const input = command(3);
    const submit = () => act(registrant, id, 'resubmit', input).expect(200);
    const [first, retry] = await Promise.all([submit(), submit()]);
    expect(first.body).toEqual(retry.body);
    expect(first.body).toMatchObject({
      approvalStatus: 'pending_approval',
      version: 4,
    });
    await act(registrant, id, 'resubmit', command(4)).expect(409);
    const { body } = await act(admin, id, 'approve', command(4)).expect(200);
    expect(body).toMatchObject({
      id,
      addressLine,
      approvalStatus: 'approved',
      version: 5,
      registeredByUserId: registrant.id,
      updatedByUserId: admin.id,
      createdAt: original.createdAt,
      referenceLocation: original.referenceLocation,
    });
    await act(registrant, id, 'resubmit', command(5)).expect(409);
    expect(await history(id)).toMatchObject([
      { eventType: 'pending_approval', actorUserId: registrant.id },
      {
        eventType: 'rejected',
        actorUserId: admin.id,
        reason,
        cancelledOrderCount: 0,
      },
      { eventType: 'edited', actorUserId: registrant.id },
      {
        eventType: 'resubmitted',
        actorUserId: registrant.id,
        createdAt: first.body.updatedAt,
      },
      { eventType: 'approved', actorUserId: admin.id },
    ]);
    const notices = await tenantRef(admin.tenantId)
      .collection('notifications')
      .where('relatedEntityId', '==', id)
      .get();
    expect(notices.docs.map((doc) => doc.get('userId')).sort()).toEqual(
      [admin.id, admin.id, registrant.id, registrant.id].sort(),
    );
  });

  it('keeps archive and restore Admin-only, Tenant-scoped, versioned and separate from approval', async () => {
    const { id } = await createShop(registrant);
    for (const action of ['archive', 'restore']) {
      await act(registrant, id, action, command(1)).expect(403);
      await act(outsider, id, action, command(1)).expect(404);
      await act(admin, id, action, {
        ...command(1),
        approvalStatus: 'approved',
      }).expect(400);
    }
    await act(admin, id, 'restore', command(1)).expect(409);
    const archive = command(1);
    const { body } = await act(admin, id, 'archive', archive).expect(200);
    expect(body).toMatchObject({
      approvalStatus: 'pending_approval',
      archivedAt: body.updatedAt,
      archivedByUserId: admin.id,
      version: 2,
    });
    await act(admin, id, 'archive', archive).expect(200, body);
    await act(admin, id, 'restore', { ...archive, expectedVersion: 2 }).expect(
      409,
    );
    await act(admin, id, 'archive', command(2)).expect(409);
    await act(admin, id, 'approve', command(2)).expect(409);
    await act(admin, id, 'reject', {
      ...command(2),
      reason: 'Wrong phone',
    }).expect(409);
    await act(admin, id, 'restore', command(1)).expect(409);
    const { body: restored } = await act(
      admin,
      id,
      'restore',
      command(2),
    ).expect(200);
    expect(restored).toMatchObject({
      approvalStatus: 'pending_approval',
      archivedAt: null,
      archivedByUserId: null,
      version: 3,
    });
    await act(admin, id, 'reject', {
      ...command(3),
      reason: 'Wrong phone',
    }).expect(200);
    await act(admin, id, 'archive', command(4)).expect(200);
    await act(registrant, id, 'resubmit', command(5)).expect(404);
    const result = await act(admin, id, 'restore', command(5)).expect(200);
    expect(result.body.approvalStatus).toBe('rejected');
    expect(await history(id)).toMatchObject([
      { eventType: 'pending_approval' },
      {
        eventType: 'archived',
        actorUserId: admin.id,
        createdAt: body.archivedAt,
      },
      {
        eventType: 'restored',
        actorUserId: admin.id,
        createdAt: restored.updatedAt,
      },
      { eventType: 'rejected', reason: 'Wrong phone' },
      { eventType: 'archived' },
      { eventType: 'restored' },
    ]);
  });

  it('serializes competing archive and approval at the same version', async () => {
    const { id } = await createShop(registrant);
    const responses = await Promise.all([
      act(admin, id, 'archive', command(1)),
      act(admin, id, 'approve', command(1)),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const winner = responses.find((r) => r.status === 200)!.body;
    expect(responses.find((r) => r.status === 409)!.body.current).toEqual(
      winner,
    );
    expect(winner.approvalStatus).toBe(
      winner.archivedAt ? 'pending_approval' : 'approved',
    );
    expect(await history(id)).toMatchObject([
      { eventType: 'pending_approval' },
      { eventType: winner.archivedAt ? 'archived' : 'approved', version: 2 },
    ]);
  });

  it('preserves Visits, Orders and Payments and allows collection while the Shop is archived', async () => {
    const { id } = await createShop(admin, 'Market Street');
    const { body: visit } = await request(app)
      .post('/api/visits')
      .set('Cookie', teammate.cookie)
      .send({ submissionId: randomUUID(), shopId: id, ...missingEvidence })
      .expect(201);
    const visitRef = tenantRef(admin.tenantId)
      .collection('visits')
      .doc(visit.id);
    const evidence = (await visitRef.get()).data();
    const product = await createProduct(admin);
    const order = await createOrder(teammate, id, product.id);
    const collector = session(teammate, 'salesman');
    await recordPayment(collector, order.id, {
      submissionId: randomUUID(),
      paymentMethod: 'cash',
      amountPaid: '5.50',
    });
    const before = await orderDetail(collector, order.id);
    expect(before).toMatchObject({ shopAvailable: true });
    await act(admin, id, 'archive', command(1)).expect(200);
    await request(app).get(path(id)).set('Cookie', teammate.cookie).expect(404);
    const list = async (actor: Actor, includeArchived = false) =>
      (
        await request(app)
          .get('/api/shops')
          .query({ search: 'Market Street', includeArchived })
          .set('Cookie', actor.cookie)
          .expect(200)
      ).body.shops;
    expect(await list(admin)).toEqual([]);
    expect(await list(teammate, true)).toEqual([]);
    expect(await list(admin, true)).toMatchObject([
      { id, approvalStatus: 'approved' },
    ]);
    expect((await visitRef.get()).data()).toEqual(evidence);
    expect(await orderDetail(collector, order.id)).toEqual({
      ...before,
      shopAvailable: false,
    });
    await recordPayment(collector, order.id, {
      submissionId: randomUUID(),
      paymentMethod: 'upi',
    });
    const restore = command(2);
    const { body } = await act(admin, id, 'restore', restore).expect(200);
    await act(admin, id, 'restore', restore).expect(200, body);
    expect(await list(teammate)).toEqual([body]);
    expect(await orderDetail(collector, order.id)).toMatchObject({
      shopAvailable: true,
      paymentStatus: 'paid',
      cancelledAt: null,
      items: before.items,
    });
    await createOrder(teammate, id, product.id);
  });
});
