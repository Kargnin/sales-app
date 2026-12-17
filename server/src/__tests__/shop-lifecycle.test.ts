import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { tenantRef } from '../db/schema.js';
import { orderDetail, recordPayment } from '../services/order.service.js';
import {
  type Actor,
  createOrder,
  createProduct,
  createShop,
  missingPhoto,
  registerAdmin,
  registerSalesman,
  session,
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
      .send({ submissionId: randomUUID(), shopId: id, photo: missingPhoto })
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
    expect(await orderDetail(collector, order.id)).toEqual(before);
    await recordPayment(collector, order.id, {
      submissionId: randomUUID(),
      paymentMethod: 'upi',
    });
    const restore = command(2);
    const { body } = await act(admin, id, 'restore', restore).expect(200);
    await act(admin, id, 'restore', restore).expect(200, body);
    expect(await list(teammate)).toEqual([body]);
    expect(await orderDetail(collector, order.id)).toMatchObject({
      paymentStatus: 'paid',
      cancelledAt: null,
      items: before.items,
    });
    await createOrder(teammate, id, product.id);
  });
});
