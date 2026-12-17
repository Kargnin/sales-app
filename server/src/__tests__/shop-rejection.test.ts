import { randomUUID } from 'node:crypto';
import { GrpcStatus } from 'firebase-admin/firestore';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/connection.js';
import { shops, tenantRef } from '../db/schema.js';
import {
  cancelOrdersForShopRejection,
  cancelPublicOrder,
  orderDetail,
  orders,
  publicOrder,
  revenueRef,
} from '../services/order.service.js';
import {
  correctPayment,
  recordPayment,
} from '../services/order-finance.service.js';
import {
  type Actor,
  createOrder,
  createProduct,
  createShop,
  publicTokenFrom,
  registerAdmin,
  registerSalesman,
  session,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';

describe('Order cancellation on Shop rejection', () => {
  let admin: Actor, salesman: Actor;
  let productId: string;
  const reason = 'Incorrect Shop address';
  const command = () => ({
    submissionId: randomUUID(),
    expectedVersion: 1,
    reason,
  });
  const reject = (shopId: string, input = command(), actor = admin) =>
    request(app)
      .post('/api/shops/' + shopId + '/reject')
      .set('Cookie', actor.cookie)
      .send(input);
  const tenant = () => tenantRef(admin.tenantId);
  const saved = (id: string) => orders(admin.tenantId).doc(id);
  const submit = (shopId: string, creator = salesman) =>
    createOrder(creator, shopId, productId);

  // New Orders require approval. Only emulator fixtures put a Shop with
  // existing Orders into review, without introducing a product transition.
  const putUnderReview = (id: string) =>
    shops(admin.tenantId)
      .doc(id)
      .update({ approvalStatus: 'pending_approval' });

  async function events(id: string, type: string) {
    const rows = await tenant()
      .collection('auditLogs')
      .where('entityId', '==', id)
      .where('eventType', '==', type)
      .get();
    return rows.docs.map((row) => row.data());
  }
  async function recipients(id: string) {
    const rows = await tenant()
      .collection('notifications')
      .where('relatedEntityId', '==', id)
      .where('type', '==', 'order_status')
      .get();
    return rows.docs.map((row) => row.get('userId')).sort();
  }
  async function totals() {
    const rows = await db.getAll(
      revenueRef(admin.tenantId),
      revenueRef(admin.tenantId, admin.id),
      revenueRef(admin.tenantId, salesman.id),
    );
    return rows.map((row) => row.get('total'));
  }

  beforeEach(async () => {
    admin = await registerAdmin();
    salesman = await registerSalesman(admin);
    productId = (await createProduct(admin, 'Soap', '25.50')).id;
  });

  it('allows only the Tenant Admin to reject a pending Shop with no Orders', async () => {
    const shop = await createShop(salesman);
    const input = command();
    await reject(shop.id, input, salesman).expect(403);
    await reject(shop.id, input, await registerAdmin()).expect(404);
    const { body } = await reject(shop.id, input).expect(200);
    expect(body).toMatchObject({
      id: shop.id,
      approvalStatus: 'rejected',
      version: 2,
    });
    expect(await events(shop.id, 'rejected')).toMatchObject([
      { actorUserId: admin.id, reason, cancelledOrderCount: 0 },
    ]);
    expect((await orders(admin.tenantId).get()).empty).toBe(true);
    expect((await tenant().collection('revenue').get()).empty).toBe(true);
  });

  it('cancels each pre-dispatch Order once on concurrent retries, preserving sales and collection history', async () => {
    const shop = await createShop(admin);
    const unpaid = await submit(shop.id);
    const partial = await submit(shop.id);
    const paid = await submit(shop.id, admin);
    const actor = session(admin, 'admin');
    const payment = await recordPayment(actor, partial.id, {
      submissionId: randomUUID(),
      paymentMethod: 'upi',
      amountPaid: '12.00',
    });
    await correctPayment(actor, partial.id, payment.payment.id, {
      expectedVersion: payment.version,
      submissionId: randomUUID(),
      effectiveAmount: '10.25',
      reason: 'Wrong amount',
    });
    await recordPayment(actor, paid.id, {
      submissionId: randomUUID(),
      paymentMethod: 'cash',
    });
    await saved(partial.id).update({
      fulfilmentStage: 'preparing',
      fulfilmentStartedAt: partial.createdAt,
    });
    await saved(paid.id).update({
      fulfilmentStage: 'ready_for_dispatch',
      fulfilmentStartedAt: paid.createdAt,
      cancellationWindowExpiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const before = await Promise.all(
      [unpaid, partial, paid].map(({ id }) => orderDetail(actor, id)),
    );
    expect(await totals()).toEqual(['76.50', '25.50', '51.00']);
    await putUnderReview(shop.id);

    const input = command();
    const [{ body }, retry] = await Promise.all([
      reject(shop.id, input).expect(200),
      reject(shop.id, input).expect(200),
    ]);
    expect(retry.body).toEqual(body);
    await reject(shop.id, input).expect(200, body);
    await reject(shop.id, { ...input, reason: 'Changed' }).expect(409);
    await reject(shop.id).expect(409);
    expect(await events(shop.id, 'rejected')).toMatchObject([
      { cancelledOrderCount: 3 },
    ]);
    expect(await totals()).toEqual(['0.00', '0.00', '0.00']);
    for (const original of before) {
      const { id, createdByUserId, paidAmount } = original;
      expect(await orderDetail(actor, id)).toEqual({
        ...original,
        allowedActions: [],
        history: [
          expect.objectContaining({
            eventType: 'shop_rejected',
            reason,
            version: original.version + 1,
            createdAt: body.updatedAt,
          }),
          ...original.history,
        ],
        version: original.version + 1,
        updatedAt: body.updatedAt,
        cancelledAt: body.updatedAt,
        outstandingAmount: '0.00',
        refundStatus: id === unpaid.id ? 'not_required' : 'due',
        refundDue: paidAmount,
      });
      expect(await events(id, 'shop_rejected')).toMatchObject([
        { actorUserId: admin.id, reason, createdAt: body.updatedAt },
      ]);
      expect(await recipients(id)).toEqual(
        [...new Set([admin.id, createdByUserId])].sort(),
      );
    }
    const pending = await request(app)
      .get('/api/orders?status=pending_collection')
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(pending.body.pagination.totalCount).toBe(0);
    const unpaidHistory = await request(app)
      .get('/api/orders?status=unpaid')
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(unpaidHistory.body.orders).toMatchObject([
      { id: unpaid.id, outstandingAmount: '0.00', paymentStatus: 'unpaid' },
    ]);
    const due = await request(app)
      .get('/api/orders?status=due')
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(
      due.body.orders.map((order: { id: string }) => order.id).sort(),
    ).toEqual([partial.id, paid.id].sort());
    const summary = await publicOrder(publicTokenFrom(partial));
    expect(summary).toMatchObject({
      refundStatus: 'due',
      refundDue: '10.25',
      paymentStatus: 'partially_paid',
    });
    expect(JSON.stringify(summary)).not.toContain(reason);
    await expect(
      recordPayment(actor, partial.id, {
        submissionId: randomUUID(),
        paymentMethod: 'cash',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('leaves dispatched, delivered, cancelled, other Shop and other Tenant Orders untouched', async () => {
    const shop = await createShop(admin);
    const target = await submit(shop.id);
    const dispatched = await submit(shop.id);
    const delivered = await submit(shop.id, admin);
    const priorDispatch = await submit(shop.id);
    const cancelled = await submit(shop.id);
    const unrelated = await submit((await createShop(admin)).id);
    for (const [order, fulfilmentStage] of [
      [dispatched, 'dispatched'],
      [delivered, 'delivered'],
      [priorDispatch, 'ready_for_dispatch'],
    ] as const) {
      await saved(order.id).update({
        fulfilmentStage,
        fulfilmentStartedAt: order.createdAt,
        dispatchedAt: order.createdAt,
      });
    }
    await cancelPublicOrder({
      token: publicTokenFrom(cancelled),
      submissionId: randomUUID(),
    });
    const other = await registerAdmin();
    const foreign = await createOrder(
      other,
      (await createShop(other)).id,
      (await createProduct(other)).id,
    );
    const foreignRef = orders(other.tenantId).doc(foreign.id);
    // Force the same Shop identifier in two Tenant namespaces.
    await foreignRef.update({ shopId: shop.id });
    const unchanged = await db.getAll(
      saved(dispatched.id),
      saved(delivered.id),
      saved(priorDispatch.id),
      saved(cancelled.id),
      saved(unrelated.id),
      foreignRef,
    );
    await putUnderReview(shop.id);
    await reject(shop.id).expect(200);
    expect((await saved(target.id).get()).get('cancelledAt')).toBeTruthy();
    for (const row of unchanged) {
      expect((await row.ref.get()).data()).toEqual(row.data());
    }
    expect(await events(shop.id, 'rejected')).toMatchObject([
      { cancelledOrderCount: 1 },
    ]);
    expect(await totals()).toEqual(['102.00', '25.50', '76.50']);
    expect((await revenueRef(other.tenantId).get()).get('total')).toBe('25.50');
  });

  it('checks cancellation authority and rolls all staged effects back if the Shop write fails', async () => {
    const shop = await createShop(admin);
    const { id } = await submit(shop.id);
    await putUnderReview(shop.id);
    const pending = await shops(admin.tenantId).doc(shop.id).get();
    const before = await saved(id).get();
    const now = new Date().toISOString();
    await expect(
      db.runTransaction((tx) =>
        cancelOrdersForShopRejection(
          tx,
          session(salesman, 'salesman'),
          shop.id,
          reason,
          now,
        ),
      ),
    ).rejects.toMatchObject({ status: 403 });
    const failed = db.runTransaction(async (tx) => {
      const result = await cancelOrdersForShopRejection(
        tx,
        session(admin, 'admin'),
        shop.id,
        reason,
        now,
      );
      expect(result).toEqual({ cancelledOrderCount: 1 });
      // Force a real commit failure after the Order writes have been staged.
      tx.create(pending.ref, pending.data()!);
    });
    await expect(failed).rejects.toMatchObject({
      code: GrpcStatus.ALREADY_EXISTS,
    });
    expect((await pending.ref.get()).data()).toEqual(pending.data());
    expect((await saved(id).get()).data()).toEqual(before.data());
    expect(await events(id, 'shop_rejected')).toHaveLength(0);
    expect(await recipients(id)).toHaveLength(0);
    expect((await revenueRef(admin.tenantId).get()).get('total')).toBe('25.50');
  });

  it('serializes a competing Retailer cancellation with rejection without a second revenue deduction', async () => {
    const shop = await createShop(admin);
    const order = await submit(shop.id);
    await putUnderReview(shop.id);
    const [, retailer] = await Promise.all([
      reject(shop.id).expect(200),
      request(app)
        .post('/api/orders/public/cancel')
        .send({ submissionId: randomUUID(), token: publicTokenFrom(order) }),
    ]);
    expect([200, 409]).toContain(retailer.status);
    const retailerWon = retailer.status === 200;
    expect(await events(shop.id, 'rejected')).toMatchObject([
      { cancelledOrderCount: retailerWon ? 0 : 1 },
    ]);
    expect(await events(order.id, 'retailer_cancelled')).toHaveLength(
      retailerWon ? 1 : 0,
    );
    expect(await events(order.id, 'shop_rejected')).toHaveLength(
      retailerWon ? 0 : 1,
    );
    expect(await recipients(order.id)).toEqual([admin.id, salesman.id].sort());
    expect((await saved(order.id).get()).get('version')).toBe(2);
    expect((await revenueRef(admin.tenantId).get()).get('total')).toBe('0.00');
  });

  it('refuses an oversized rejection atomically and allows the original submission after resolution', async () => {
    const shop = await createShop(admin);
    const submitted = await submit(shop.id);
    const original = (await saved(submitted.id).get()).data()!;
    const seed = db.batch();
    for (let index = 0; index < 50; index++) {
      const id = randomUUID();
      seed.create(saved(id), { ...original, id, submissionId: randomUUID() });
    }
    for (const creator of [undefined, salesman.id])
      seed.set(revenueRef(admin.tenantId, creator), { total: '1300.50' });
    await seed.commit();
    await putUnderReview(shop.id);
    const input = command();
    await reject(shop.id, input).expect(409);
    expect(
      (await shops(admin.tenantId).doc(shop.id).get()).get('approvalStatus'),
    ).toBe('pending_approval');
    expect(
      (await orders(admin.tenantId).where('cancelledAt', '==', null).get())
        .size,
    ).toBe(51);
    expect(
      (
        await tenant()
          .collection('commandReceipts')
          .doc(input.submissionId)
          .get()
      ).exists,
    ).toBe(false);
    expect(await events(shop.id, 'rejected')).toHaveLength(0);
    expect((await revenueRef(admin.tenantId).get()).get('total')).toBe(
      '1300.50',
    );

    await saved(original.id).update({
      fulfilmentStage: 'dispatched',
      dispatchedAt: original.createdAt,
    });
    await reject(shop.id, input).expect(200);
    expect(await events(shop.id, 'rejected')).toMatchObject([
      { cancelledOrderCount: 50 },
    ]);
    expect((await revenueRef(admin.tenantId).get()).get('total')).toBe('25.50');
  });
});
