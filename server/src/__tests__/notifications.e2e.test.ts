import { randomUUID } from 'node:crypto';
import { beforeAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import { notificationListSchema } from '@sales-app/shared';
import { app } from './helpers/http.js';
import {
  type Actor,
  registerAdmin,
  registerSalesman,
  createShop,
  missingEvidence,
  createProduct,
  createOrder,
  orderBody,
  publicTokenFrom,
} from './helpers/fixtures.js';

describe('Notification delivery and read state', () => {
  let admin: Actor, salesman: Actor, colleague: Actor, outsider: Actor;
  const path = '/api/notifications';
  const list = async (actor: Actor) => {
    const { body } = await request(app)
      .get(path + '?limit=100')
      .set('Cookie', actor.cookie)
      .expect(200);
    return notificationListSchema.parse(body).notifications;
  };
  const read = (actor: Actor, id: string) =>
    request(app)
      .patch(path + '/' + id + '/read')
      .set('Cookie', actor.cookie)
      .expect(200);

  beforeAll(async () => {
    admin = await registerAdmin();
    salesman = await registerSalesman(admin);
    colleague = await registerSalesman(admin);
    outsider = await registerAdmin();
  });

  it('requires authentication', async () => {
    await request(app).get(path).expect(401);
  });

  it.each(['approve', 'reject'])(
    'delivers a pending Shop to the Admin then %s to its registrant',
    async (action) => {
      const shop = await createShop(salesman);
      const submission = (await list(admin)).find(
        (n) => n.relatedEntityId === shop.id,
      );
      expect(submission).toMatchObject({
        type: 'shop_approval',
        destination: 'shop_review',
        isRead: false,
      });
      expect(submission?.message).not.toContain(shop.primaryPhone);
      expect(
        (await list(salesman)).some((n) => n.relatedEntityId === shop.id),
      ).toBe(false);
      await request(app)
        .post('/api/shops/' + shop.id + '/' + action)
        .set('Cookie', admin.cookie)
        .send({
          submissionId: randomUUID(),
          expectedVersion: 1,
          ...(action === 'reject' ? { reason: 'Wrong address' } : {}),
        })
        .expect(200);
      const reply = (await list(salesman)).filter(
        (n) => n.relatedEntityId === shop.id,
      );
      expect(reply).toHaveLength(1);
      expect(reply[0]).toMatchObject({
        type: 'shop_approval',
        destination: 'shop_detail',
        isRead: false,
      });
      expect(reply[0].message).toContain(action);
      expect(
        (await list(colleague)).some((n) => n.relatedEntityId === shop.id),
      ).toBe(false);
    },
  );

  it('emits no Order notification for an unavailable Shop', async () => {
    const shop = await createShop(salesman);
    const product = await createProduct(admin, 'No Order');
    const before = await list(admin);
    await request(app)
      .post('/api/orders')
      .set('Cookie', salesman.cookie)
      .send(orderBody(shop.id, product.id))
      .expect(409);
    expect(await list(admin)).toEqual(before);
  });

  it('links the Admin’s check-in notice to the new Visit', async () => {
    const shop = await createShop(admin);
    const { body: visit } = await request(app)
      .post('/api/visits')
      .set('Cookie', salesman.cookie)
      .send({
        submissionId: randomUUID(),
        shopId: shop.id,
        ...missingEvidence,
      })
      .expect(201);
    const notice = (await list(admin)).find(
      (n) => n.relatedEntityId === visit.id,
    );
    expect(notice).toMatchObject({
      type: 'new_visit',
      destination: 'visit_review',
      isRead: false,
    });
  });

  it('notifies Admin of an Order and both Admin and Creator of Retailer cancellation', async () => {
    const shop = await createShop(admin);
    const product = await createProduct(admin);
    const order = await createOrder(salesman, shop.id, product.id);
    expect(await list(admin)).toContainEqual(
      expect.objectContaining({
        type: 'new_order',
        destination: 'order_detail',
        relatedEntityId: order.id,
      }),
    );
    await request(app)
      .post('/api/orders/public/cancel')
      .send({ submissionId: randomUUID(), token: publicTokenFrom(order) })
      .expect(200);
    for (const actor of [admin, salesman]) {
      const notice = (await list(actor)).filter(
        (n) => n.type === 'order_status' && n.relatedEntityId === order.id,
      );
      expect(notice).toHaveLength(1);
      expect(notice[0].destination).toBe('order_detail');
      expect(JSON.stringify(notice)).not.toContain(publicTokenFrom(order));
    }
    expect(await list(colleague)).toEqual([]);
  });

  it('rejects the removed generic status update without sending a misleading notification', async () => {
    const shop = await createShop(admin);
    const product = await createProduct(admin, 'Another');
    const order = await createOrder(salesman, shop.id, product.id);
    for (const actor of [admin, salesman]) {
      await request(app)
        .patch('/api/orders/' + order.id + '/status')
        .set('Cookie', actor.cookie)
        .send({ status: 'dispatched' })
        .expect(404);
    }
    expect(
      (await list(salesman)).filter((n) => n.relatedEntityId === order.id),
    ).toEqual([]);
  });

  it('paginates only the current user’s notices', async () => {
    await createShop(salesman);
    const current = await list(admin);
    const { body } = await request(app)
      .get(path + '?page=1&limit=1')
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(body.notifications).toEqual([current[0]]);
    expect(body.notifications[0]).not.toHaveProperty('userId');
    expect(body.notifications[0]).not.toHaveProperty('tenantId');
    expect(body.pagination.totalCount).toBe(current.length);
  });

  it('isolates read updates by tenant and recipient', async () => {
    const shop = await createShop(salesman);
    const notice = (await list(admin)).find(
      (n) => n.relatedEntityId === shop.id,
    )!;
    expect(await list(outsider)).toEqual([]);
    for (const other of [outsider, salesman]) {
      await read(other, notice.id);
      expect((await list(admin)).find((n) => n.id === notice.id)?.isRead).toBe(
        false,
      );
    }
    await read(admin, notice.id);
    expect((await list(admin)).find((n) => n.id === notice.id)?.isRead).toBe(
      true,
    );
  });

  it('marks all notices read for only the current recipient', async () => {
    await createShop(salesman);
    const {
      body: { readThrough },
    } = await request(app).get(path).set('Cookie', admin.cookie).expect(200);
    await request(app)
      .patch(path + '/mark-all-read')
      .set('Cookie', admin.cookie)
      .send({ readThrough })
      .expect(200, { success: true, hasMore: false });
    expect((await list(admin)).every((n) => n.isRead)).toBe(true);
    expect((await list(salesman)).some((n) => !n.isRead)).toBe(true);
  });

  it('keeps missing notification updates idempotent', async () => {
    const { body } = await read(admin, randomUUID());
    expect(body.success).toBe(true);
  });
});
