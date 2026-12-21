import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type Actor,
  createOrder,
  createProduct,
  createShop,
  missingEvidence,
  orderBody,
  publicTokenFrom,
  registerAdmin,
  registerSalesman,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';

const read = (actor: Actor, path: string, query: object = {}) =>
  request(app)
    .get('/api/' + path)
    .set('Cookie', actor.cookie)
    .query(query);
const post = (actor: Actor, path: string, input: object) =>
  request(app)
    .post('/api/' + path)
    .set('Cookie', actor.cookie)
    .send({ submissionId: randomUUID(), ...input });
const start = (actor: Actor, shopId: string) =>
  post(actor, 'visits', { shopId, ...missingEvidence });
const deactivate = (admin: Actor, actor: Actor) =>
  request(app)
    .patch('/api/users/' + actor.id)
    .set('Cookie', admin.cookie)
    .send({ submissionId: randomUUID(), status: 'inactive' })
    .expect(200);

async function team() {
  const admin = await registerAdmin();
  const registrant = await registerSalesman(admin);
  const colleague = await registerSalesman(admin);
  const product = await createProduct(admin);
  return { admin, registrant, colleague, productId: product.id };
}

describe('Salesman access across Shop registrations', () => {
  let outsider: Actor;
  beforeAll(async () => {
    outsider = await registerSalesman(await registerAdmin());
  });

  it('separates Available Shops from private submissions through rejection, resubmission and approval', async () => {
    const { admin, registrant, colleague, productId } = await team();
    const pending = await createShop(registrant, 'A Market');
    const rejected = await createShop(registrant, 'B Market');
    const archived = await createShop(registrant, 'C Market');
    const available = await createShop(admin, 'D Market');
    const reason = 'Correct the phone number';
    const shop = 'shops/' + rejected.id;
    const submissions = 'shops/submissions';
    const detail = submissions + '/' + rejected.id;
    await post(admin, shop + '/reject', { expectedVersion: 1, reason }).expect(
      200,
    );
    await post(admin, 'shops/' + archived.id + '/approve', {
      expectedVersion: 1,
    }).expect(200);
    await post(admin, 'shops/' + archived.id + '/archive', {
      expectedVersion: 2,
    }).expect(200);

    for (const actor of [registrant, colleague]) {
      const { body } = await read(actor, 'shops', {
        includeArchived: true,
      }).expect(200);
      expect(body.shops).toEqual([available]);
      await read(actor, 'shops', { approvalStatus: 'rejected' }).expect(403);
      await read(actor, submissions + '/' + archived.id).expect(404);
    }
    for (const { id } of [pending, rejected, archived]) {
      await read(colleague, 'shops/' + id).expect(404);
      await start(colleague, id).expect(409);
      await post(colleague, 'orders', orderBody(id, productId)).expect(409);
    }
    await read(admin, submissions).expect(403);
    for (const actor of [colleague, outsider]) {
      await read(actor, detail).expect(404);
      expect((await read(actor, submissions).expect(200)).body.shops).toEqual(
        [],
      );
    }

    const { body: page } = await read(registrant, submissions, {
      limit: 1,
    }).expect(200);
    expect(page.shops).toMatchObject([
      { id: pending.id, rejectionReason: null },
    ]);
    expect(page.pagination.totalCount).toBe(2);
    const next = { limit: 1, cursor: page.pagination.nextCursor };
    const { body } = await read(registrant, submissions, next).expect(200);
    expect(body.shops).toMatchObject([
      { id: rejected.id, rejectionReason: reason },
    ]);
    expect((await read(registrant, detail).expect(200)).body).toEqual(
      body.shops[0],
    );
    await read(registrant, 'shops', next).expect(400);
    await read(colleague, submissions, next).expect(400);

    await request(app)
      .patch('/api/' + shop)
      .set('Cookie', registrant.cookie)
      .send({
        submissionId: randomUUID(),
        expectedVersion: 2,
        primaryPhone: '+919876543211',
      })
      .expect(200);
    expect(
      (await read(registrant, detail).expect(200)).body.rejectionReason,
    ).toBe(reason);
    await post(registrant, shop + '/resubmit', { expectedVersion: 3 }).expect(
      200,
    );
    expect((await read(registrant, detail).expect(200)).body).toMatchObject({
      approvalStatus: 'pending_approval',
      rejectionReason: null,
    });
    await post(admin, shop + '/approve', { expectedVersion: 4 }).expect(200);
    const own = await read(registrant, submissions, {
      approvalStatus: 'approved',
    }).expect(200);
    expect(own.body.shops).toMatchObject([
      { id: rejected.id, rejectionReason: null },
    ]);
    const shared = await read(colleague, 'shops', { search: 'b mar' }).expect(
      200,
    );
    expect(shared.body.shops).toMatchObject([
      { id: rejected.id, registeredByUserId: registrant.id },
    ]);
    expect(shared.body.shops[0]).not.toHaveProperty('rejectionReason');
    await read(colleague, detail).expect(404);
  });

  it('preserves the registrant, visitor and each Creator independently after deactivation', async () => {
    const { admin, registrant, colleague, productId } = await team();
    const { id: shopId } = await createShop(registrant);
    await post(admin, 'shops/' + shopId + '/approve', {
      expectedVersion: 1,
    }).expect(200);
    await read(outsider, 'shops/' + shopId).expect(404);
    await start(outsider, shopId).expect(404);
    await post(outsider, 'orders', orderBody(shopId, productId)).expect(404);
    await post(colleague, 'visits', {
      shopId,
      ...missingEvidence,
      salesmanId: registrant.id,
    }).expect(400);
    const { body: visit } = await start(colleague, shopId).expect(201);
    const field = {
      ...orderBody(shopId, productId),
      intakeMethod: 'in_person',
    };
    const linked = { ...field, visitId: visit.id };
    await post(colleague, 'orders', field).expect(400);
    await post(colleague, 'orders', {
      ...linked,
      intakeMethod: 'phone',
    }).expect(400);
    await post(colleague, 'orders', {
      ...linked,
      createdByUserId: registrant.id,
    }).expect(400);
    await post(registrant, 'orders', linked).expect(404);
    await post(admin, 'orders', linked).expect(403);

    for (const creator of [admin, colleague]) {
      const phone = await createOrder(creator, shopId, productId);
      const { body } = await read(admin, 'orders/' + phone.id).expect(200);
      expect(body).toMatchObject({
        createdByUserId: creator.id,
        creatorRole: creator === admin ? 'admin' : 'salesman',
        intakeMethod: 'phone',
        visitId: null,
        activeHolds: [],
      });
    }
    const { body: order } = await post(colleague, 'orders', linked).expect(201);
    expect(order).toMatchObject({
      shopId,
      createdByUserId: colleague.id,
      intakeMethod: 'in_person',
      visitId: visit.id,
      activeHolds: ['visit_review'],
    });
    expect(
      (await read(registrant, 'orders', { shopId }).expect(200)).body.orders,
    ).toEqual([]);
    expect(
      (await read(registrant, 'visits', { shopId }).expect(200)).body.visits,
    ).toEqual([]);
    for (const actor of [registrant, colleague]) {
      await deactivate(admin, actor);
      await read(actor, 'shops/submissions').expect(401);
      await read(actor, 'orders', { status: 'due' }).expect(401);
    }

    const next = await registerSalesman(admin);
    expect(
      (await read(next, 'shops/' + shopId).expect(200)).body.registeredByUserId,
    ).toBe(registrant.id);
    await start(next, shopId).expect(201);
    const original = await read(admin, 'visits/' + visit.id).expect(200);
    expect(original.body).toMatchObject({
      salesmanId: colleague.id,
      sessionStatus: 'completed',
      order: { id: order.id, createdByUserId: colleague.id },
    });
    expect(
      (await read(admin, 'orders/' + order.id).expect(200)).body,
    ).toMatchObject({
      createdByUserId: colleague.id,
      creatorRole: 'salesman',
      visitId: visit.id,
    });
  });

  it('lets an unrelated Salesman find and settle a Refund without access to other Orders, links or Admin controls', async () => {
    const { admin, registrant, colleague, productId } = await team();
    const { id: shopId } = await createShop(registrant, 'Market Street');
    await post(admin, 'shops/' + shopId + '/approve', {
      expectedVersion: 1,
    }).expect(200);
    const { body: visit } = await start(colleague, shopId).expect(201);
    const { body: order } = await post(colleague, 'orders', {
      ...orderBody(shopId, productId),
      intakeMethod: 'in_person',
      visitId: visit.id,
    }).expect(201);
    const path = 'orders/' + order.id;
    await post(admin, path + '/payments', {
      amountPaid: '15.00',
      paymentMethod: 'cash',
      notes: 'Private ledger note',
    }).expect(201);
    await deactivate(admin, registrant);
    const recorder = await registerSalesman(admin);
    await read(recorder, path).expect(403);
    await post(admin, path + '/cancel', {
      expectedVersion: 2,
      reason: 'Duplicate',
    }).expect(200);
    const unpaid = await createOrder(admin, shopId, productId);
    await post(admin, 'orders/' + unpaid.id + '/cancel', {
      expectedVersion: 1,
      reason: 'Retailer called',
    }).expect(200);
    await read(recorder, 'orders/' + unpaid.id).expect(403);
    for (const query of [
      {},
      { status: 'cancelled' },
      { status: 'partially_paid' },
      { status: 'not_required' },
    ]) {
      expect(
        (await read(recorder, 'orders', query).expect(200)).body.orders,
      ).toEqual([]);
    }

    const due = { status: 'due', search: 'market' };
    expect(
      (await read(outsider, 'orders', due).expect(200)).body.orders,
    ).toEqual([]);
    await read(outsider, path).expect(404);
    const { body: page } = await read(recorder, 'orders', due).expect(200);
    expect(page.orders).toMatchObject([
      {
        id: order.id,
        refundDue: '15.00',
        createdByUserId: colleague.id,
        visitId: null,
        activeHolds: [],
      },
    ]);
    expect(page.orders[0]).not.toHaveProperty('shareUrl');
    const { body: detail } = await read(recorder, path).expect(200);
    expect(detail).toMatchObject({
      shareUrl: null,
      shopAvailable: true,
      visitId: null,
      visit: null,
      activeHolds: [],
      history: [],
      payments: [{ effectiveAmount: '15.00' }],
    });
    expect(JSON.stringify(detail)).not.toContain(visit.id);
    await read(recorder, 'visits/sessions/' + visit.id).expect(404);
    expect(JSON.stringify(detail)).not.toContain(publicTokenFrom(order));
    expect(JSON.stringify(detail)).not.toMatch(
      /Private ledger note|Duplicate|allowedActions|corrections|canCorrectPayments/,
    );
    for (const suffix of ['/summary', '/signing', '/signing/link']) {
      await read(recorder, path + suffix).expect(403);
    }
    await post(recorder, path + '/start-preparing', {
      expectedVersion: detail.version,
    }).expect(403);
    const refund = {
      expectedVersion: detail.version,
      amount: '5.00',
      refundMethod: 'cash',
    };
    await post(outsider, path + '/refunds', refund).expect(404);
    await post(registrant, path + '/refunds', refund).expect(401);
    await post(recorder, path + '/refunds', {
      ...refund,
      recordedByUserId: admin.id,
    }).expect(400);
    const { body: partial } = await post(
      recorder,
      path + '/refunds',
      refund,
    ).expect(201);
    expect(partial.refund.recordedByUserId).toBe(recorder.id);
    expect(
      (await read(recorder, 'orders', due).expect(200)).body.orders,
    ).toEqual([]);

    await post(admin, 'shops/' + shopId + '/archive', {
      expectedVersion: 2,
    }).expect(200);
    await read(recorder, 'shops/' + shopId).expect(404);
    const remaining = await read(recorder, 'orders', {
      status: 'partially_refunded',
      shopId,
    }).expect(200);
    expect(remaining.body.orders).toMatchObject([
      { id: order.id, refundDue: '10.00' },
    ]);
    expect((await read(recorder, path).expect(200)).body).toMatchObject({
      shopAvailable: false,
      refundStatus: 'partially_refunded',
      refundDue: '10.00',
      refundedAmount: '5.00',
      refunds: [{ amount: '5.00', recordedByUserId: recorder.id }],
    });
    await post(recorder, path + '/refunds', {
      ...refund,
      expectedVersion: partial.version,
      amount: '10.00',
    }).expect(201);
    const settled = await read(recorder, 'orders', {
      status: 'refunded',
    }).expect(200);
    expect(settled.body.orders).toMatchObject([
      { id: order.id, refundDue: '0.00' },
    ]);
  });
});
