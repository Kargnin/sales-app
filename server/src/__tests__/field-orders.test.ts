import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  orderPreviewSchema,
  salesmanOrderDetailSchema,
  type OrderDraft,
} from '@sales-app/shared';
import { products } from '../db/schema.js';
import {
  createProduct,
  createShop,
  missingEvidence,
  orderBody,
  registerAdmin,
  registerSalesman,
  type Actor,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';
import { prepareTrustedVisit } from './helpers/visit-evidence.js';

describe('Connected Salesman Orders', () => {
  let admin: Actor, seller: Actor, peer: Actor;
  beforeAll(async () => {
    admin = await registerAdmin();
    seller = await registerSalesman(admin);
    peer = await registerSalesman(admin);
  });

  const get = (path: string, actor = seller) =>
    request(app)
      .get('/api/' + path)
      .set('Cookie', actor.cookie);
  const post = (path: string, body: object, actor = seller) =>
    request(app)
      .post('/api/' + path)
      .set('Cookie', actor.cookie)
      .send(body);
  const review = async (draft: OrderDraft) =>
    orderPreviewSchema.parse(
      (await post('orders/preview', draft).expect(200)).body,
    );
  const detail = async (path: string, actor = seller) =>
    salesmanOrderDetailSchema.parse((await get(path, actor).expect(200)).body);

  it.each(['release-for-fulfilment', 'cancel'])(
    'keeps the rejected Visit and its Order separate through %s and Shop archival',
    async (action) => {
      const { id: shopId } = await createShop(admin);
      const { id: productId } = await createProduct(admin, 'History ' + action);
      const { body: visit } = await post('visits', {
        ...missingEvidence,
        submissionId: randomUUID(),
        shopId,
      }).expect(201);
      const { body: placed } = await post('orders', {
        ...orderBody(shopId, productId),
        intakeMethod: 'in_person',
        visitId: visit.id,
      }).expect(201);
      const session = 'visits/sessions/' + visit.id;
      const path = 'orders/' + placed.id;
      const reason = 'Confidential Admin reason';
      expect((await get(session).expect(200)).body).toMatchObject({
        shopAvailable: true,
        order: { activeHolds: ['visit_review'], cancelledAt: null },
        visit: { orderId: placed.id, resolvedAt: null },
      });
      const { body: review } = await post(
        'visits/' + visit.id + '/review',
        {
          submissionId: randomUUID(),
          decision: 'reject',
          reason,
        },
        admin,
      ).expect(200);
      const resolution = {
        reviewStatus: 'admin_rejected',
        resolvedAt: review.resolvedAt,
      };
      expect((await get(session).expect(200)).body).toMatchObject({
        order: { activeHolds: ['order_review'], cancelledAt: null },
        visit: resolution,
      });
      const { body: result } = await post(
        path + '/' + action,
        {
          submissionId: randomUUID(),
          expectedVersion: review.orders[0].version,
          reason,
        },
        admin,
      ).expect(200);
      await post(
        'shops/' + shopId + '/archive',
        {
          submissionId: randomUUID(),
          expectedVersion: 1,
        },
        admin,
      ).expect(200);
      await get('shops/' + shopId).expect(404);
      const sessionRead = await get(session).expect(200);
      const cancelledAt = action === 'cancel' ? expect.any(String) : null;
      expect(sessionRead.body).toMatchObject({
        shopAvailable: false,
        order: { activeHolds: [], cancelledAt },
        visit: { ...resolution, orderId: placed.id },
      });
      const current = await detail(path);
      expect(current).toMatchObject({
        shopAvailable: false,
        items: placed.items,
        activeHolds: [],
        cancelledAt,
        version: result.version,
        visitId: visit.id,
        visit: {
          ...resolution,
          startedAt: visit.startedAt,
          lateCompletedAt: null,
        },
        history: [
          {
            eventType:
              action === 'cancel' ? 'admin_cancelled' : 'order_released',
            activeHolds: [],
          },
          { eventType: 'visit_rejected', activeHolds: ['order_review'] },
          { eventType: 'submitted', activeHolds: ['visit_review'] },
        ],
      });
      expect(sessionRead.text + JSON.stringify(current)).not.toMatch(
        /Confidential|reviewReason|reviewedByUserId|actorUserId|latitude|mediaId/,
      );
    },
  );

  it('finds a Product, collects a phone Order and recovers current balances after a colleague refunds it', async () => {
    const { id: shopId } = await createShop(admin);
    const product = await createProduct(admin, 'Mint Soap');
    await products(admin.tenantId).doc(product.id).update({ stockQuantity: 0 });
    const catalog = await get('products?search=mint').expect(200);
    expect(catalog.body.products).toEqual([product]);
    await get('products/' + product.id).expect(200, product);
    const preview = await review({
      shopId,
      intakeMethod: 'phone',
      items: [{ productId: product.id, quantity: 2 }],
    });
    expect(preview.totalAmount).toBe('51.00');
    const input = orderBody(
      shopId,
      product.id,
      2,
      preview.items[0].expectedProductVersion,
    );
    const { body: order } = await post('orders', input).expect(201);
    expect(order).toMatchObject({
      createdByUserId: seller.id,
      visitId: null,
      activeHolds: [],
      totalAmount: preview.totalAmount,
      shareUrl: expect.any(String),
    });
    const path = 'orders/' + order.id;
    const partial = await post(path + '/payments', {
      submissionId: randomUUID(),
      paymentMethod: 'upi',
      amountPaid: '18.25',
      reference: 'Private reference',
    }).expect(201);
    expect(partial.body).toMatchObject({
      paymentStatus: 'partially_paid',
      outstandingAmount: '32.75',
    });
    const full = { submissionId: randomUUID(), paymentMethod: 'cash' };
    const { body: paid } = await post(path + '/mark-paid', full).expect(201);
    expect(paid).toMatchObject({
      paymentStatus: 'paid',
      outstandingAmount: '0.00',
      payment: { recordedByUserId: seller.id, amountPaid: '32.75' },
    });
    await post(path + '/mark-paid', full).expect(201, paid);
    await get(path, peer).expect(403);
    const cancel = {
      submissionId: randomUUID(),
      expectedVersion: paid.version,
      reason: 'Admin only',
    };
    await post(path + '/cancel', cancel).expect(403);
    await post(path + '/cancel', cancel, admin).expect(200);
    const due = await detail(path, peer);
    expect(due).toMatchObject({ shareUrl: null, refundDue: '51.00' });
    const refund = {
      submissionId: randomUUID(),
      expectedVersion: due.version,
      refundMethod: 'cash',
      amount: due.refundDue,
    };
    const { body: settled } = await post(
      path + '/refunds',
      refund,
      peer,
    ).expect(201);
    await post(path + '/refunds', refund, peer).expect(201, settled);
    await post(
      path + '/signing',
      { submissionId: randomUUID(), recipientEmail: 'shop@example.com' },
      peer,
    ).expect(403);
    await get(path + '/signing/link', peer).expect(403);
    await get(path + '/summary', peer).expect(403);
    await post('orders', input).expect(201, order);
    const current = await detail(path);
    expect(current).toMatchObject({
      shareUrl: order.shareUrl,
      cancellationWindowExpiresAt: order.cancellationWindowExpiresAt,
      paymentStatus: 'paid',
      refundStatus: 'refunded',
      refundDue: '0.00',
      refunds: [{ recordedByUserId: peer.id, amount: '51.00' }],
    });
    expect(current.payments).toHaveLength(2);
    expect(JSON.stringify(current)).not.toMatch(/Private reference|Admin only/);
  });

  it('keeps a stale review uncommitted and recovers the one late Order after Admin acceptance', async () => {
    const trusted = await prepareTrustedVisit(admin, seller);
    await trusted.upload().expect(200);
    const { body: visit } = await trusted.start().expect(201);
    const { id: shopId } = trusted.shop;
    const { id: productId } = await createProduct(admin, 'Lemon Soap');
    const draft: OrderDraft = {
      shopId,
      intakeMethod: 'in_person',
      items: [{ productId, quantity: 2 }],
    };
    const reviewLinked = async () => {
      const { items } = await review(draft);
      return {
        ...orderBody(shopId, productId, 2, items[0].expectedProductVersion),
        intakeMethod: draft.intakeMethod,
        visitId: visit.id,
      };
    };
    const stale = await reviewLinked();
    await request(app)
      .patch('/api/products/' + productId)
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        expectedVersion: 1,
        sellingPrice: '28.90',
      })
      .expect(200);
    const conflict = await post('orders', stale).expect(409);
    expect(conflict.body.current).toMatchObject({
      version: 2,
      sellingPrice: '28.90',
    });
    await get('orders/submissions/' + stale.submissionId).expect(200, {
      submissionId: stale.submissionId,
      orderId: null,
    });
    const session = 'visits/sessions/' + visit.id;
    expect((await get(session).expect(200)).body.visit).toMatchObject({
      sessionStatus: 'active',
      orderId: null,
    });
    const input = await reviewLinked();
    await post('orders', input, peer).expect(404);
    const visitPath = 'visits/' + visit.id;
    const closed = await post(
      visitPath + '/force-close',
      {
        submissionId: randomUUID(),
        reason: 'Admin closed the Session',
      },
      admin,
    ).expect(200);
    const { body: order } = await post('orders', input).expect(201);
    expect(order).toMatchObject({
      createdByUserId: seller.id,
      visitId: visit.id,
      totalAmount: '57.80',
      activeHolds: ['visit_review'],
      fulfilmentStage: 'not_started',
    });
    expect(
      Date.parse(order.cancellationWindowExpiresAt) -
        Date.parse(order.createdAt),
    ).toBe(86400000);
    expect((await get(session).expect(200)).body.visit).toMatchObject({
      sessionStatus: 'force_closed',
      endedAt: closed.body.endedAt,
      lateCompletedAt: order.createdAt,
      orderId: order.id,
      reviewStatus: 'review_required',
    });
    await post(
      visitPath + '/review',
      {
        submissionId: randomUUID(),
        decision: 'accept',
        reason: 'Confirmed by retailer',
      },
      admin,
    ).expect(200);
    const path = 'orders/' + order.id;
    await post(
      path + '/start-preparing',
      { submissionId: randomUUID(), expectedVersion: 2 },
      admin,
    ).expect(200);
    const { submissionId } = input;
    await get('orders/submissions/' + submissionId).expect(200, {
      submissionId,
      orderId: order.id,
    });
    await get('orders/submissions/' + submissionId, peer).expect(200, {
      submissionId,
      orderId: null,
    });
    await post('orders', input).expect(201, order);
    await post('orders', { ...input, submissionId: randomUUID() }).expect(409);
    const current = await detail(path);
    expect(current).toMatchObject({
      activeHolds: [],
      fulfilmentStage: 'preparing',
      shopAvailable: true,
      visit: {
        reviewStatus: 'admin_accepted',
        lateCompletedAt: order.createdAt,
        resolvedAt: expect.any(String),
      },
      cancellationWindowExpiresAt: order.cancellationWindowExpiresAt,
      history: [
        { eventType: 'fulfilment_advanced', activeHolds: [] },
        { eventType: 'visit_accepted', activeHolds: [] },
        { eventType: 'submitted', activeHolds: ['visit_review'] },
      ],
    });
    expect(JSON.stringify(current)).not.toMatch(
      /Confirmed by retailer|Admin closed|mediaId|latitude/,
    );
  });
});
