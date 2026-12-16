import { randomUUID } from 'node:crypto';
import type { AuthPayload } from '@sales-app/shared';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { app } from '../app.js';
import { db } from '../db/connection.js';
import { membershipRef, shops, tenantRef } from '../db/schema.js';
import { registerMembership } from '../services/membership.service.js';
import {
  cancelPublicOrder,
  correctPayment,
  orderDetail,
  orderForAction,
  recordPayment,
  recordRefund,
} from '../services/order.service.js';
import {
  type Actor,
  createOrder,
  createProduct,
  createShop,
  publicTokenFrom,
  registerAdmin,
  registerSalesman,
} from './helpers/fixtures.js';

function session(user: Actor, role: AuthPayload['role']): AuthPayload {
  return { sub: user.id, tenantId: user.tenantId, role, tokenVersion: 0 };
}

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
      .set('Authorization', actor.token);

  it('rejects an inactive member and a closing Tenant across all protected route families', async () => {
    const inactive = await registerSalesman(admin);
    const closing = await registerAdmin();
    await request(app)
      .patch('/api/users/' + inactive.id)
      .set('Authorization', admin.token)
      .send({ status: 'inactive' })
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
        .set('Authorization', actor.token)
        .expect(401);
    }
  });

  it('denies Team actions to Salesmen and protects the sole Admin even through profile edits', async () => {
    const path = '/api/users';
    await get(colleague, 'users').expect(403);
    await request(app)
      .post(path + '/generate-invite')
      .set('Authorization', colleague.token)
      .expect(403);
    await request(app)
      .patch(path + '/' + creator.id)
      .set('Authorization', colleague.token)
      .send({ status: 'inactive' })
      .expect(403);
    await expect(
      registerMembership(
        { username: randomUUID(), password: 'fixture-only' },
        { actor: session(colleague, 'salesman') },
      ),
    ).rejects.toMatchObject({ status: 403 });
    for (const fields of [
      { role: 'salesman' },
      { status: 'inactive' },
      { tenantId: outsider.tenantId },
    ]) {
      await request(app)
        .patch(path + '/me')
        .set('Authorization', admin.token)
        .send(fields)
        .expect(400);
    }
    await request(app)
      .delete(path + '/' + admin.id)
      .set('Authorization', admin.token)
      .expect(404);
    expect((await get(admin, 'users').expect(200)).body.admin).toMatchObject({
      id: admin.id,
      status: 'active',
    });
  });

  it('does not accept a second Admin membership as the Tenant Admin', async () => {
    const extra = await registerSalesman(admin);
    await membershipRef(extra.id).update({ role: 'admin' });
    await get(extra, 'products').expect(401);
    await expect(
      registerMembership(
        { username: randomUUID(), password: 'fixture-only' },
        { actor: session(extra, 'admin') },
      ),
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
      paymentMethod: 'cash',
      amountPaid: '15.00',
      notes: 'Internal note',
    });
    await get(colleague, path).expect(403);
    await correctPayment(owner, order.id, payment.id, {
      effectiveAmount: '12.00',
      reason: 'Private correction',
    });
    await cancelPublicOrder(publicTokenFrom(order));
    await recordRefund(other, order.id, {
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
      await expect(
        access({ ...seller, tokenVersion: 3 }),
      ).rejects.toMatchObject({ status: 401 });
    }
  });

  it('checks live membership in the Order transaction even without the HTTP middleware', async () => {
    const staff = await registerSalesman(admin);
    const order = await createOrder(staff, shopId, productId);
    const actor = session(staff, 'salesman');
    await membershipRef(staff.id).update({ status: 'inactive' });
    await expect(orderDetail(actor, order.id)).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      recordPayment(actor, order.id, { paymentMethod: 'cash' }),
    ).rejects.toMatchObject({ status: 401 });
    expect(
      (await orderDetail(session(admin, 'admin'), order.id)).payments,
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
        .set('Authorization', actor.token)
        .send(changes)
        .expect(404);
    }
    const token = publicTokenFrom(order);
    await request(app)
      .post('/api/orders/public/cancel')
      .send({ token, ...changes })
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
