import { createHash, randomUUID } from 'node:crypto';
import { beforeAll, it, describe, expect } from 'vitest';
import request from 'supertest';
import {
  session,
  registerAdmin,
  registerSalesman,
  createProduct,
  createShop,
  createOrder,
  orderBody,
  publicTokenFrom,
  type Actor,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';
import { shops, tenantRef } from '../db/schema.js';
import {
  correctPayment,
  orders,
  recordRefund,
} from '../services/order.service.js';
import { db } from '../db/connection.js';

describe('Order persistence, Retailer access and payments', () => {
  let admin: Actor, salesman: Actor, outsider: Actor;
  let shopId: string, productId: string;
  const base = '/api/orders';
  const saved = (id: string) => orders(admin.tenantId).doc(id);
  const link = (token: string) =>
    db
      .collection('orderLinks')
      .doc(createHash('sha256').update(token).digest('hex'));
  const payments = async (id: string) =>
    (await saved(id).collection('payments').get()).docs.map((d) => d.data());
  const path = (id: string) => base + '/' + id;
  const publicOrder = (token: string) =>
    request(app).get(base + '/public/' + token);
  const cancel = (token: string, submissionId = randomUUID()) =>
    request(app)
      .post(base + '/public/cancel')
      .send({ submissionId, token });
  const pay = (
    id: string,
    amountPaid: unknown,
    who = admin,
    submissionId = randomUUID(),
  ) =>
    request(app)
      .post(path(id) + '/payments')
      .set('Cookie', who.cookie)
      .send({ submissionId, paymentMethod: 'upi', amountPaid });
  const quickPay = (id: string, submissionId = randomUUID()) =>
    request(app)
      .post(path(id) + '/mark-paid')
      .set('Cookie', admin.cookie)
      .send({ submissionId, paymentMethod: 'cash' });
  const submit = (input: object) =>
    request(app).post(base).set('Cookie', salesman.cookie).send(input);
  const newOrder = () => createOrder(salesman, shopId, productId);

  beforeAll(async () => {
    admin = await registerAdmin();
    salesman = await registerSalesman(admin);
    outsider = await registerAdmin();
    shopId = (await createShop(admin)).id;
    productId = (await createProduct(admin)).id;
  });

  describe('Submission reconciliation', () => {
    it('returns one Order, link, audit and notification for concurrent or delayed attempts', async () => {
      const input = orderBody(shopId, productId);
      const tenant = tenantRef(admin.tenantId);
      const [first, retry] = await Promise.all([
        submit(input).expect(201),
        submit(input).expect(201),
      ]);
      expect(retry.body).toEqual(first.body);
      const { id } = first.body;
      const token = publicTokenFrom(first.body);
      expect(
        (
          await orders(admin.tenantId)
            .where('submissionId', '==', input.submissionId)
            .get()
        ).size,
      ).toBe(1);
      expect(
        (await db.collection('orderLinks').where('orderId', '==', id).get())
          .size,
      ).toBe(1);
      expect(
        (await tenant.collection('auditLogs').where('entityId', '==', id).get())
          .size,
      ).toBe(1);
      expect(
        (
          await tenant
            .collection('notifications')
            .where('relatedEntityId', '==', id)
            .get()
        ).size,
      ).toBe(1);

      const cancellation = randomUUID();
      await cancel(token, cancellation).expect(200);
      await cancel(token, cancellation).expect(200);
      expect((await saved(id).get()).data()?.version).toBe(2);
      expect((await submit(input).expect(201)).body).toEqual(first.body);
      await link(token).update({ revokedAt: new Date().toISOString() });
      await cancel(token, cancellation).expect(404);
      expect((await submit(input).expect(201)).body).toEqual({
        ...first.body,
        shareUrl: null,
      });
      const receipts = tenant.collection('commandReceipts');
      for (const key of [input.submissionId, cancellation]) {
        const receipt = (await receipts.doc(key).get()).data();
        expect(receipt).toBeDefined();
        expect(JSON.stringify(receipt)).not.toContain(token);
      }
    });

    it('rejects changed orders, actors, targets and amounts without exposing the original receipt', async () => {
      const input = orderBody(shopId, productId);
      const { body: first } = await submit(input).expect(201);
      const changed = await submit({
        ...input,
        items: [{ productId, quantity: 2 }],
      }).expect(409);
      expect(JSON.stringify(changed.body)).not.toContain(
        publicTokenFrom(first),
      );
      await request(app)
        .post(base)
        .set('Cookie', admin.cookie)
        .send(input)
        .expect(409);
      await pay(first.id, '1', salesman, input.submissionId).expect(409);
      const second = await newOrder();
      const key = randomUUID();
      const { body } = await pay(first.id, '10', admin, key).expect(201);
      expect(body.submissionId).toBe(key);
      await pay(first.id, '10', salesman, key).expect(409);
      await pay(second.id, '10', admin, key).expect(409);
      await pay(first.id, '12', admin, key).expect(409);
      await quickPay(first.id, key).expect(409);
      const closing = randomUUID();
      const paid = await quickPay(first.id, closing).expect(201);
      expect((await quickPay(first.id, closing).expect(201)).body).toEqual(
        paid.body,
      );
      // Decimal normalization and later activity do not change the first acknowledgement.
      expect(
        (await pay(first.id, '10.00', admin, key).expect(201)).body,
      ).toEqual(body);
      expect(await payments(first.id)).toHaveLength(2);
      expect(await payments(second.id)).toHaveLength(0);
    });
  });

  describe('Submission', () => {
    it('requires authentication', async () => {
      await request(app)
        .post(base)
        .send(orderBody(shopId, productId))
        .expect(401);
    });
    it('cannot place orders for a missing Shop', async () => {
      await submit(orderBody(randomUUID(), productId)).expect(404);
    });
    it('cannot place orders for a Shop from another Tenant', async () => {
      const other = await createShop(outsider);
      await submit(orderBody(other.id, productId)).expect(404);
    });
    it('cannot use a pending or archived Shop', async () => {
      const pending = await createShop(salesman, 'Pending Shop');
      await submit(orderBody(pending.id, productId)).expect(409);
      const archived = await createShop(admin, 'Archived Shop');
      await shops(admin.tenantId).doc(archived.id).update({
        archivedAt: new Date().toISOString(),
        archivedByUserId: admin.id,
      });
      await submit(orderBody(archived.id, productId)).expect(409);
    });
    it('rejects a Product outside the Tenant', async () => {
      const other = await createProduct(outsider);
      await submit(orderBody(shopId, other.id)).expect(400);
    });
    it('rejects an unknown Product without a partial write', async () => {
      const before = (await orders(admin.tenantId).get()).size;
      const body = orderBody(shopId, productId);
      body.items.push({ productId: randomUUID(), quantity: 1 });
      await submit(body).expect(400);
      expect((await orders(admin.tenantId).get()).size).toBe(before);
    });
    it('cannot use an archived Product', async () => {
      const other = await createProduct(admin, 'Archived');
      await request(app)
        .post('/api/products/' + other.id + '/archive')
        .set('Cookie', admin.cookie)
        .send({ submissionId: randomUUID(), expectedVersion: other.version })
        .expect(200);
      await submit(orderBody(shopId, other.id)).expect(400);
    });
    it.each([0, -1, 1.5])('rejects invalid quantity %s', async (qty) => {
      await submit(orderBody(shopId, productId, qty)).expect(400);
    });
    it('requires distinct products and a non-empty Order', async () => {
      const body = orderBody(shopId, productId);
      await submit({ ...body, items: [] }).expect(400);
      await submit({ ...body, items: [body.items[0], body.items[0]] }).expect(
        400,
      );
    });
    it.each([
      { createdByUserId: randomUUID() },
      { totalAmount: '0.01' },
      { status: 'confirmed' },
      { tenantId: randomUUID() },
      { source: 'whatsapp' },
    ])('rejects client-controlled fields %o', async (values) => {
      await submit({ ...orderBody(shopId, productId), ...values }).expect(400);
    });
    it('rejects client unit prices', async () => {
      const body = orderBody(shopId, productId);
      await submit({
        ...body,
        items: [{ ...body.items[0], unitPrice: '0.01' }],
      }).expect(400);
    });
    it('derives the Admin Creator for a phone order', async () => {
      const order = await createOrder(admin, shopId, productId);
      expect(order).toMatchObject({
        createdByUserId: admin.id,
        intakeMethod: 'phone',
        fulfilmentStage: 'not_started',
        totalAmount: '25.50',
      });
      expect(order).not.toHaveProperty('salesmanId');
      await request(app)
        .get(path(order.id))
        .set('Cookie', salesman.cookie)
        .expect(403);
    });
    it('lists only scoped orders for each role and denies cross-Tenant reads', async () => {
      const otherShop = await createShop(admin, 'Second Store');
      const own = await createOrder(salesman, otherShop.id, productId);
      const other = await createOrder(admin, otherShop.id, productId);
      const list = await request(app)
        .get(base + '/shop/' + otherShop.id)
        .set('Cookie', salesman.cookie)
        .expect(200);
      expect(list.body.orders.map((order: { id: string }) => order.id)).toEqual(
        [own.id],
      );
      const page = await request(app)
        .get(base + '?page=1&limit=1&shopId=' + otherShop.id)
        .set('Cookie', admin.cookie)
        .expect(200);
      expect(page.body.pagination).toMatchObject({
        totalCount: 2,
        totalPages: 2,
        nextCursor: expect.any(String),
      });
      expect(page.body.orders).toHaveLength(1);
      await request(app)
        .get(path(other.id))
        .set('Cookie', outsider.cookie)
        .expect(404);
      await request(app)
        .get(base + '/shop/' + otherShop.id)
        .set('Cookie', outsider.cookie)
        .expect(404);
    });
    it('computes exact totals and snapshots across multiple Products', async () => {
      const second = await createProduct(admin, 'Mini Soap', '0.07');
      const input = orderBody(shopId, productId, 2);
      input.items.push({ productId: second.id, quantity: 3 });
      const { body: order } = await submit(input).expect(201);
      expect(order.totalAmount).toBe('51.21');
      expect(order.createdByUserId).toBe(salesman.id);
      const detail = await request(app)
        .get(path(order.id))
        .set('Cookie', salesman.cookie)
        .expect(200);
      expect(detail.body.items).toContainEqual({
        productId: second.id,
        productNameSnapshot: 'Mini Soap',
        unitSellingPrice: '0.07',
        quantity: 3,
        subtotal: '0.21',
      });
    });
    it('preserves historical item names and prices after catalog changes', async () => {
      const product = await createProduct(admin, 'Old Name', '15.99');
      const order = await createOrder(salesman, shopId, product.id, 3);
      await request(app)
        .patch('/api/products/' + product.id)
        .set('Cookie', admin.cookie)
        .send({
          submissionId: randomUUID(),
          expectedVersion: 1,
          name: 'New Name',
          sellingPrice: '35.00',
        })
        .expect(200);
      for (const [action, expectedVersion] of [
        ['archive', 2],
        ['restore', 3],
      ])
        await request(app)
          .post('/api/products/' + product.id + '/' + action)
          .set('Cookie', admin.cookie)
          .send({ submissionId: randomUUID(), expectedVersion })
          .expect(200);
      const next = await createOrder(salesman, shopId, product.id, 3);
      expect(next.items[0]).toMatchObject({
        productNameSnapshot: 'New Name',
        unitSellingPrice: '35.00',
        subtotal: '105.00',
      });
      const { body } = await publicOrder(publicTokenFrom(order)).expect(200);
      expect(body.items).toEqual([
        {
          productNameSnapshot: 'Old Name',
          unitSellingPrice: '15.99',
          quantity: 3,
          subtotal: '47.97',
        },
      ]);
      expect(body.totalAmount).toBe('47.97');
    });
    it('does not expose a generic Order status setter', async () => {
      const order = await newOrder();
      for (const who of [admin, salesman]) {
        await request(app)
          .patch(path(order.id) + '/status')
          .set('Cookie', who.cookie)
          .send({ status: 'delivered' })
          .expect(404);
      }
      const result = await request(app)
        .get(path(order.id))
        .set('Cookie', admin.cookie)
        .expect(200);
      expect(result.body.fulfilmentStage).toBe('not_started');
    });
  });

  describe('Public scope and cancellation', () => {
    it('returns tracking and commercial totals without internal identifiers', async () => {
      const order = await newOrder();
      const { body } = await publicOrder(publicTokenFrom(order)).expect(200);
      expect(body).toMatchObject({
        shopName: 'Corner Store',
        businessName: 'Sales',
        totalAmount: '25.50',
        paymentStatus: 'unpaid',
        cancelledAt: null,
      });
      for (const secret of [
        admin.tenantId,
        salesman.id,
        shopId,
        productId,
        publicTokenFrom(order),
        '+919876543210',
      ]) {
        expect(JSON.stringify(body)).not.toContain(secret);
      }
      expect(body).not.toHaveProperty('publicTokenHash');
    });
    it('never accepts a missing or unknown public token', async () => {
      await publicOrder('').expect(404);
      await publicOrder(randomUUID()).expect(404);
      await cancel(randomUUID()).expect(404);
      await cancel('').expect(400);
    });
    it.each(['expired', 'revoked'])(
      'denies %s public credentials',
      async (reason) => {
        const order = await newOrder();
        await link(publicTokenFrom(order)).update(
          reason === 'expired'
            ? { expiresAt: new Date(Date.now() - 3600000).toISOString() }
            : { revokedAt: new Date().toISOString() },
        );
        await publicOrder(publicTokenFrom(order)).expect(404);
        await cancel(publicTokenFrom(order)).expect(404);
        const { body } = await request(app)
          .get(path(order.id))
          .set('Cookie', admin.cookie)
          .expect(200);
        expect(body.shareUrl).toBeNull();
      },
    );
    it('sets the cancellation deadline to 24 hours and permits a single direct cancellation before fulfilment', async () => {
      const order = await newOrder();
      expect(
        Date.parse(order.cancellationWindowExpiresAt) -
          Date.parse(order.createdAt),
      ).toBe(86400000);
      await cancel(publicTokenFrom(order)).expect(200);
      await cancel(publicTokenFrom(order)).expect(409);
      const { body } = await publicOrder(publicTokenFrom(order)).expect(200);
      expect(body.cancelledAt).toBeTruthy();
      expect(body.items).toHaveLength(1);
      expect(body.fulfilmentStage).toBe('not_started');
    });
    it('rejects direct cancellation after the window, independent of public tracking access', async () => {
      const order = await newOrder();
      await saved(order.id).update({
        cancellationWindowExpiresAt: new Date(Date.now() - 1000).toISOString(),
      });
      await cancel(publicTokenFrom(order)).expect(409);
      await publicOrder(publicTokenFrom(order)).expect(200);
    });
    it.each([
      'preparing',
      'ready_for_dispatch',
      'dispatched',
      'delivered',
    ] as const)('denies direct cancellation at %s', async (fulfilmentStage) => {
      const order = await newOrder();
      await saved(order.id).update({ fulfilmentStage });
      await cancel(publicTokenFrom(order)).expect(409);
    });
    it('never reopens direct cancellation after a fulfilment correction', async () => {
      const order = await newOrder();
      await saved(order.id).update({
        fulfilmentStartedAt: new Date().toISOString(),
      });
      await cancel(publicTokenFrom(order)).expect(409);
    });
    it('accepts only one concurrent cancellation', async () => {
      const order = await newOrder();
      const responses = await Promise.all([
        cancel(publicTokenFrom(order)),
        cancel(publicTokenFrom(order)),
      ]);
      expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    });
  });

  describe('Payments', () => {
    it('projects effective collections to field staff, protects correction history, and shows only totals publicly', async () => {
      const order = await newOrder();
      const actor = session(admin, 'admin');
      const { body: first } = await pay(order.id, '10.10').expect(201);
      expect(first).toMatchObject({
        outstandingAmount: '15.40',
        payment: { recordedByUserId: admin.id, amountPaid: '10.10' },
      });
      const corrected = await correctPayment(
        actor,
        order.id,
        first.payment.id,
        {
          submissionId: randomUUID(),
          effectiveAmount: '9.12',
          reason: 'Correction visible to Admin only',
        },
      );
      expect(corrected).toMatchObject({
        outstandingAmount: '16.38',
        paidAmount: '9.12',
      });
      const detail = (who: Actor) =>
        request(app).get(path(order.id)).set('Cookie', who.cookie).expect(200);
      const { body: adminView } = await detail(admin);
      expect(adminView.canCorrectPayments).toBe(true);
      expect(adminView.payments[0]).toMatchObject({
        amountPaid: '10.10',
        effectiveAmount: '9.12',
      });
      expect(adminView.corrections).toEqual([corrected.correction]);
      await cancel(publicTokenFrom(order)).expect(200);
      const refunded = await recordRefund(actor, order.id, {
        submissionId: randomUUID(),
        amount: '2.12',
        refundMethod: 'upi',
      });
      expect(refunded).toMatchObject({
        refundDue: '7.00',
        refundStatus: 'partially_refunded',
        outstandingAmount: '0.00',
      });
      const { body: field } = await detail(salesman);
      expect(field.payments[0].effectiveAmount).toBe('9.12');
      expect(field.payments[0]).not.toHaveProperty('amountPaid');
      expect(field).not.toHaveProperty('corrections');
      expect(field).not.toHaveProperty('canCorrectPayments');
      expect(field.refunds).toEqual([refunded.refund]);
      expect((await detail(admin)).body.canCorrectPayments).toBe(false);
      const { body: view } = await publicOrder(publicTokenFrom(order)).expect(
        200,
      );
      expect(view).toMatchObject({
        refundDue: '7.00',
        refundedAmount: '2.12',
        updatedAt: refunded.updatedAt,
        disclaimer: 'Not a tax invoice',
      });
      for (const key of [
        'refunds',
        'payments',
        'corrections',
        'shareUrl',
        'submissionId',
      ])
        expect(view).not.toHaveProperty(key);
    });
    it('records full payment from an Admin with the correct actor', async () => {
      const order = await newOrder();
      const { body } = await pay(order.id, '25.50').expect(201);
      expect(body.paymentStatus).toBe('paid');
      const [row] = await payments(order.id);
      expect(row).toMatchObject({
        recordedByUserId: admin.id,
        amountPaid: '25.50',
        tenantId: admin.tenantId,
      });
    });
    it('combines partial collections from both roles', async () => {
      const order = await newOrder();
      const first = await pay(order.id, '0.10', salesman).expect(201);
      expect(first.body.paymentStatus).toBe('partially_paid');
      const second = await pay(order.id, '25.40').expect(201);
      expect(second.body.paymentStatus).toBe('paid');
      const { body } = await request(app)
        .get(path(order.id))
        .set('Cookie', admin.cookie)
        .expect(200);
      expect(body.paidAmount).toBe('25.50');
      expect(body.payments).toHaveLength(2);
      expect(body.payments).toContainEqual(
        expect.objectContaining({
          recordedByUserId: salesman.id,
          amountPaid: '0.10',
        }),
      );
    });
    it('rejects excess payment even by a single paise and fully paid Orders', async () => {
      const order = await newOrder();
      await pay(order.id, '1.00').expect(201);
      await pay(order.id, '24.51').expect(409);
      await pay(order.id, '24.50').expect(201);
      await pay(order.id, '1.00').expect(409);
      await quickPay(order.id).expect(409);
    });
    it('rejects missing and foreign Orders', async () => {
      const order = await newOrder();
      await pay(randomUUID(), '1').expect(404);
      await pay(order.id, '1', outsider).expect(404);
    });
    it('blocks further payment on cancellation and preserves original collections', async () => {
      const order = await newOrder();
      await pay(order.id, '15.25').expect(201);
      await cancel(publicTokenFrom(order)).expect(200);
      await quickPay(order.id).expect(409);
      await pay(order.id, '1').expect(409);
      const result = await publicOrder(publicTokenFrom(order)).expect(200);
      expect(result.body).toMatchObject({
        paymentStatus: 'partially_paid',
        paidAmount: '15.25',
      });
    });
    it('quick payment collects only the remainder after the latest correction', async () => {
      const order = await newOrder();
      await pay(order.id, '10.00').expect(201);
      const [payment] = await payments(order.id);
      for (const effectiveAmount of ['9.00', '7.25']) {
        await correctPayment(session(admin, 'admin'), order.id, payment.id, {
          submissionId: randomUUID(),
          effectiveAmount,
          reason: 'Wrong amount',
        });
      }
      const result = await quickPay(order.id).expect(201);
      expect(result.body).toMatchObject({
        paymentStatus: 'paid',
        paidAmount: '25.50',
      });
      const history = await payments(order.id);
      expect(history.map((entry) => entry.amountPaid).sort()).toEqual([
        '10.00',
        '18.25',
      ]);
    });
    it.each(['0', '0.00', '-1', '5.001', 5])(
      'rejects invalid payment %s',
      async (amount) => {
        const order = await newOrder();
        await pay(order.id, amount).expect(400);
      },
    );
  });

  describe('Token confidentiality', () => {
    it('stores a SHA-256 digest only and denies public access using the digest', async () => {
      const order = await newOrder();
      const row = (await saved(order.id).get()).data();
      const hash = createHash('sha256')
        .update(publicTokenFrom(order))
        .digest('hex');
      const locator = (await link(publicTokenFrom(order)).get()).data();
      expect(locator).toMatchObject({
        tenantId: admin.tenantId,
        orderId: order.id,
      });
      expect(JSON.stringify([row, locator])).not.toContain(
        publicTokenFrom(order),
      );
      expect(JSON.stringify(row)).not.toContain(hash);
      expect(order).not.toHaveProperty('publicTokenHash');
      await publicOrder(hash).expect(404);
    });
    it('returns the same configured URL to Admin and Creator only after acknowledgement', async () => {
      const input = orderBody(shopId, productId);
      const created = await submit(input)
        .set('Host', 'wrong.example.org')
        .expect(201);
      const { id, shareUrl, submissionId } = created.body;
      expect(submissionId).toBe(input.submissionId);
      expect(shareUrl).toMatch(/^http:\/\/localhost:8081\/order#[\w-]{43}$/);
      expect(created.headers['cache-control']).toBe('no-store');
      expect(created.body).not.toHaveProperty('publicToken');
      for (const actor of [admin, salesman]) {
        const response = await request(app)
          .get(path(id))
          .set('Cookie', actor.cookie)
          .expect(200);
        expect(response.body.shareUrl).toBe(shareUrl);
        expect(response.headers['cache-control']).toBe('no-store');
      }
      const otherSalesman = await registerSalesman(admin);
      await request(app)
        .get(path(id))
        .set('Cookie', otherSalesman.cookie)
        .expect(403);
      await request(app)
        .get(path(id))
        .set('Cookie', outsider.cookie)
        .expect(404);
    });
    it('omits tokens from list, Shop, pagination and payment responses', async () => {
      const order = await newOrder();
      const payment = await pay(order.id, '1').expect(201);
      const responses = [payment];
      for (const url of [
        base,
        base + '/shop/' + shopId,
        base + '?page=1&limit=5',
      ]) {
        responses.push(
          await request(app).get(url).set('Cookie', admin.cookie).expect(200),
        );
      }
      for (const { body } of responses) {
        expect(JSON.stringify(body)).not.toContain(publicTokenFrom(order));
        expect(JSON.stringify(body)).not.toContain('publicToken');
      }
    });
  });
});
