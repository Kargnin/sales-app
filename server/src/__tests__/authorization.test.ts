import { randomUUID } from 'node:crypto';
import type { AuthPayload } from '@sales-app/shared';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { app } from './helpers/http.js';
import { db } from '../db/connection.js';
import { membershipRef, shops, tenantRef } from '../db/schema.js';
import { createSalesman } from '../services/membership.service.js';
import {
  cancelPublicOrder,
  orderDetail,
  orderForAction,
} from '../services/order.service.js';
import {
  correctPayment,
  recordPayment,
  recordRefund,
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

describe('Live authorization at the HTTP and transaction boundaries', () => {
  let admin: Actor, creator: Actor, colleague: Actor, outsider: Actor;
  let productId: string, shopId: string;

  beforeAll(async () => {
    admin = await registerAdmin();
    creator = await registerSalesman(admin);
    colleague = await registerSalesman(admin);
    outsider = await registerAdmin();
    shopId = (await createShop(admin)).id;
    productId = (await createProduct(admin)).id;
  });

  const get = (actor: Actor, path: string) =>
    request(app)
      .get('/api/' + path)
      .set('Cookie', actor.cookie);

  it('rejects an inactive member and a closing Tenant across all protected route families', async () => {
    const manager = await registerAdmin();
    const inactive = await registerSalesman(manager);
    const closing = await registerAdmin();
    await request(app)
      .patch('/api/users/' + inactive.id)
      .set('Cookie', manager.cookie)
      .send({ submissionId: randomUUID(), status: 'inactive' })
      .expect(200);
    await tenantRef(closing.tenantId).update({ status: 'closing' });

    for (const actor of [inactive, closing]) {
      for (const path of [
        'users/me',
        'users',
        'products',
        'shops',
        'visits',
        'orders',
        'dashboard/metrics',
        'notifications',
      ]) {
        await get(actor, path).expect(401);
      }
      await request(app)
        .patch('/api/notifications/mark-all-read')
        .set('Cookie', actor.cookie)
        .expect(401);
    }
  });

  it('denies Team actions to Salesmen and protects the sole Admin even through profile edits', async () => {
    const path = '/api/users';
    await get(colleague, 'users').expect(403);
    await request(app)
      .post(path + '/generate-invite')
      .set('Cookie', colleague.cookie)
      .expect(403);
    await request(app)
      .patch(path + '/' + creator.id)
      .set('Cookie', colleague.cookie)
      .send({ submissionId: randomUUID(), status: 'inactive' })
      .expect(403);
    await expect(
      createSalesman(session(colleague, 'salesman'), {
        submissionId: randomUUID(),
        username: randomUUID(),
        email: randomUUID() + '@example.org',
      }),
    ).rejects.toMatchObject({ status: 403 });
    for (const fields of [
      { role: 'salesman' },
      { status: 'inactive' },
      { tenantId: outsider.tenantId },
    ]) {
      await request(app)
        .patch(path + '/me')
        .set('Cookie', admin.cookie)
        .send({ submissionId: randomUUID(), phone: null, ...fields })
        .expect(400);
    }
    await request(app)
      .delete(path + '/' + admin.id)
      .set('Cookie', admin.cookie)
      .expect(404);
    expect((await get(admin, 'users').expect(200)).body.admin).toMatchObject({
      id: admin.id,
      status: 'active',
    });
  });

  it.each([{ status: 'inactive' }, { role: 'salesman' }] as const)(
    'denies stale Admin authority when the sole Admin becomes %o',
    async (change) => {
      const manager = await registerAdmin();
      const actor = session(manager, 'admin');
      const input = {
        submissionId: randomUUID(),
        username: randomUUID(),
        email: randomUUID() + '@example.org',
      };
      // Simulate an invalid Tenant without revoking the provider session.
      await membershipRef(manager.id).update(change);
      await get(manager, 'users').expect(401);
      await request(app)
        .post('/api/users')
        .set('Cookie', manager.cookie)
        .send({ ...input, role: 'admin' })
        .expect(401);
      await request(app)
        .post('/auth/firebase-token')
        .set('Cookie', manager.cookie)
        .send({})
        .expect(401);
      await expect(createSalesman(actor, input)).rejects.toMatchObject({
        status: 401,
      });
      expect((await tenantRef(manager.tenantId).get()).get('teamVersion')).toBe(
        0,
      );
    },
  );

  it('does not accept a second Admin membership as the Tenant Admin', async () => {
    const extra = await registerSalesman(await registerAdmin());
    await membershipRef(extra.id).update({ role: 'admin' });
    await get(extra, 'products').expect(401);
    await expect(
      createSalesman(session(extra, 'admin'), {
        submissionId: randomUUID(),
        username: randomUUID(),
        email: randomUUID() + '@example.org',
      }),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('applies submission visibility to Shop order filters and hides archived registrations', async () => {
    const pending = await createShop(creator);
    await get(colleague, 'orders/shop/' + pending.id).expect(404);
    await get(colleague, 'orders?shopId=' + pending.id).expect(404);
    await get(creator, 'orders/shop/' + pending.id).expect(200);
    await shops(admin.tenantId).doc(pending.id).update({
      archivedAt: new Date().toISOString(),
      archivedByUserId: admin.id,
    });
    await get(creator, 'shops/' + pending.id).expect(404);
    expect(
      (await get(creator, 'shops').expect(200)).body.shops,
    ).not.toContainEqual(expect.objectContaining({ id: pending.id }));
    await get(admin, 'shops/' + pending.id).expect(200);
  });

  it('shares and signs only with the live Admin or Creator, even when a colleague handles money', async () => {
    const order = await createOrder(creator, shopId, productId);
    const owner = session(admin, 'admin');
    const seller = session(creator, 'salesman');
    const other = session(colleague, 'salesman');
    const foreign = session(outsider, 'admin');
    const path = 'orders/' + order.id;
    const { payment } = await recordPayment(other, order.id, {
      submissionId: randomUUID(),
      paymentMethod: 'cash',
      amountPaid: '15.00',
      notes: 'Internal note',
    });
    await get(colleague, path).expect(403);
    await correctPayment(owner, order.id, payment.id, {
      expectedVersion: 2,
      submissionId: randomUUID(),
      effectiveAmount: '12.00',
      reason: 'Private correction',
    });
    await cancelPublicOrder({
      submissionId: randomUUID(),
      token: publicTokenFrom(order),
    });
    await recordRefund(other, order.id, {
      expectedVersion: 4,
      submissionId: randomUUID(),
      amount: '3.00',
      refundMethod: 'cash',
    });

    const { body } = await get(colleague, path).expect(200);
    expect(body).toMatchObject({
      paidAmount: '12.00',
      refundDue: '9.00',
      shareUrl: null,
      refunds: [{ recordedByUserId: colleague.id }],
      payments: [{ effectiveAmount: '12.00' }],
    });
    expect(JSON.stringify(body)).not.toMatch(
      /Internal note|Private correction|corrections|canCorrectPayments/,
    );
    expect(JSON.stringify(body)).not.toContain(publicTokenFrom(order));
    await get(outsider, path).expect(404);

    for (const action of [
      'orders:share',
      'orders:request-signature',
    ] as const) {
      const access = (actor: AuthPayload) =>
        db.runTransaction((tx) => orderForAction(tx, actor, order.id, action), {
          readOnly: true,
        });
      for (const actor of [owner, seller]) {
        const granted = await access(actor);
        expect(granted.order.createdByUserId).toBe(creator.id);
      }
      await expect(access(other)).rejects.toMatchObject({ status: 403 });
      await expect(access(foreign)).rejects.toMatchObject({ status: 404 });
      for (const invalid of [{ tokenVersion: 3 }, { sid: other.sid }]) {
        await expect(access({ ...seller, ...invalid })).rejects.toMatchObject({
          status: 401,
        });
      }
    }
  });

  it('checks live membership in the Order transaction even without the HTTP middleware', async () => {
    const manager = await registerAdmin();
    const staff = await registerSalesman(manager);
    const shop = await createShop(manager);
    const product = await createProduct(manager);
    const order = await createOrder(staff, shop.id, product.id);
    const actor = session(staff, 'salesman');
    await membershipRef(staff.id).update({ status: 'inactive' });
    await expect(orderDetail(actor, order.id)).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      recordPayment(actor, order.id, {
        submissionId: randomUUID(),
        paymentMethod: 'cash',
      }),
    ).rejects.toMatchObject({ status: 401 });
    expect(
      (await orderDetail(session(manager, 'admin'), order.id)).payments,
    ).toHaveLength(0);
  });

  it('rejects submitted content changes from staff and the Retailer', async () => {
    const order = await createOrder(creator, shopId, productId);
    const changes = {
      items: [],
      createdByUserId: colleague.id,
      totalAmount: '0.01',
    };
    for (const actor of [admin, creator]) {
      await request(app)
        .patch('/api/orders/' + order.id)
        .set('Cookie', actor.cookie)
        .send(changes)
        .expect(404);
    }
    const token = publicTokenFrom(order);
    await request(app)
      .post('/api/orders/public/cancel')
      .send({ submissionId: randomUUID(), token, ...changes })
      .expect(400);
    await request(app)
      .patch('/api/orders/public/' + token)
      .send(changes)
      .expect(401);
    expect(
      (await get(admin, 'orders/' + order.id).expect(200)).body,
    ).toMatchObject({
      items: order.items,
      totalAmount: order.totalAmount,
      createdByUserId: creator.id,
      cancelledAt: null,
    });
  });
});
