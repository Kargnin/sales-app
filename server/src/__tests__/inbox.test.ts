import { randomUUID } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import request from 'supertest';
import { expect, it } from 'vitest';
import { notificationListSchema } from '@sales-app/shared';
import { db } from '../db/connection.js';
import { tenantRef } from '../db/schema.js';
import {
  cleanupReadNotifications,
  notificationRecipients,
  notifyUser,
} from '../services/notification.service.js';
import {
  dispatchShopNotice,
  recordShopEvent,
} from '../services/shop-events.js';
import { app } from './helpers/http.js';
import {
  createOrder,
  createProduct,
  createShop,
  publicTokenFrom,
  registerAdmin,
  registerSalesman,
  signIn,
} from './helpers/fixtures.js';

const path = '/api/notifications';
const count = (cookie: string) =>
  request(app)
    .get(path + '/unread-count')
    .set('Cookie', cookie);
const markAll = (cookie: string, readThrough: string) =>
  request(app)
    .patch(path + '/mark-all-read')
    .set('Cookie', cookie)
    .send({ readThrough });
const mark = (cookie: string, id: string) =>
  request(app)
    .patch(path + '/' + id + '/read')
    .set('Cookie', cookie)
    .expect(200);

async function list(cookie: string, query: object = {}) {
  const { body } = await request(app)
    .get(path)
    .set('Cookie', cookie)
    .query(query)
    .expect(200);
  return notificationListSchema.parse(body);
}

it('keeps the badge and list consistent across sessions and repeat reads, without exposing recipient or private Shop data', async () => {
  const admin = await registerAdmin();
  const otherSession = await signIn(admin.email);
  const seller = await registerSalesman(admin);
  await count(admin.cookie).expect(200, { unreadCount: 0 });
  const shop = await createShop(seller);
  const page = await list(otherSession);
  expect(page.unreadCount).toBe(1);
  expect(page.notifications).toHaveLength(1);
  const [row] = page.notifications;
  expect(row).toMatchObject({
    relatedEntityId: shop.id,
    destination: 'shop_review',
    isRead: false,
  });
  for (const value of [
    admin.id,
    admin.tenantId,
    seller.id,
    shop.primaryPhone,
    'latitude',
    'deliveredAt',
  ]) {
    expect(JSON.stringify(page)).not.toContain(value);
  }
  await count(seller.cookie).expect(200, { unreadCount: 0 });
  await count(admin.cookie).expect(200, { unreadCount: 1 });
  await mark(otherSession, row.id);
  const stored = tenantRef(admin.tenantId)
    .collection('notifications')
    .doc(row.id);
  const readAt = (await stored.get()).get('readAt');
  expect(readAt).toBeInstanceOf(Timestamp);
  await mark(admin.cookie, row.id);
  expect((await stored.get()).get('readAt')).toEqual(readAt);
  expect((await list(admin.cookie)).notifications).toEqual([
    { ...row, isRead: true },
  ]);
  await count(otherSession).expect(200, { unreadCount: 0 });
});

it('binds read-all to the caller and delivery snapshot, including when an older Shop event arrives late', async () => {
  const admin = await registerAdmin();
  const seller = await registerSalesman(admin);
  const outsider = await registerAdmin();
  const shop = await createShop(seller);
  const { readThrough } = await list(admin.cookie);
  await markAll(seller.cookie, readThrough).expect(400);
  await markAll(outsider.cookie, readThrough).expect(400);
  await markAll(admin.cookie, 'x'.repeat(80)).expect(400);
  await request(app)
    .patch(path + '/mark-all-read')
    .set('Cookie', admin.cookie)
    .expect(400);
  await count(admin.cookie).expect(200, { unreadCount: 1 });

  const delayed = { ...shop, version: 2 };
  await db.runTransaction(async (tx) => {
    recordShopEvent(tx, delayed, admin.id, { eventType: 'resubmitted' });
  });
  await dispatchShopNotice(delayed);
  const recent = await createShop(seller);
  await markAll(admin.cookie, readThrough).expect(200, {
    success: true,
    hasMore: false,
  });
  const pending = await list(admin.cookie, { isRead: 'false' });
  expect(pending.notifications.map((row) => row.relatedEntityId)).toEqual([
    recent.id,
    shop.id,
  ]);
  expect(pending.unreadCount).toBe(2);
  const read = await list(admin.cookie, { isRead: 'true' });
  expect(read.pagination.totalCount).toBe(1);
  expect(read.unreadCount).toBe(2);
});

it('orders tied events by ID, bounds each read-all request to 200 rows and keeps new arrivals unread on retry', async () => {
  const admin = await registerAdmin();
  const seller = await registerSalesman(admin);
  const tenant = tenantRef(admin.tenantId);
  const createdAt = new Date().toISOString();
  const ids = Array.from({ length: 201 }, () => randomUUID());
  await db.runTransaction(async (tx) => {
    const recipients = await notificationRecipients(
      tx,
      (await tx.get(tenant)).data()!,
      [admin.id],
    );
    for (const id of ids) {
      notifyUser(
        tx,
        recipients,
        admin.id,
        {
          type: 'new_visit',
          title: 'Visit needs review',
          message: 'A salesman checked in.',
          relatedEntityId: randomUUID(),
        },
        id,
        createdAt,
      );
    }
  });
  const first = await list(admin.cookie, { limit: 100 });
  expect(first.unreadCount).toBe(201);
  const next = await list(admin.cookie, {
    limit: 100,
    cursor: first.pagination.nextCursor,
  });
  const last = await list(admin.cookie, {
    limit: 100,
    cursor: next.pagination.nextCursor,
  });
  expect(
    [...first.notifications, ...next.notifications, ...last.notifications].map(
      (row) => row.id,
    ),
  ).toEqual(ids.sort().reverse());
  expect(last.pagination.nextCursor).toBeNull();
  await markAll(admin.cookie, first.readThrough).expect(200, {
    success: true,
    hasMore: true,
  });
  await count(admin.cookie).expect(200, { unreadCount: 1 });
  const recent = await createShop(seller);
  for (let attempt = 0; attempt < 2; attempt++) {
    await markAll(admin.cookie, first.readThrough).expect(200, {
      success: true,
      hasMore: false,
    });
  }
  await count(admin.cookie).expect(200, { unreadCount: 1 });
  expect(
    (await list(admin.cookie, { isRead: 'false' })).notifications.map(
      (row) => row.relatedEntityId,
    ),
  ).toEqual([recent.id]);
});

it('skips an inactive Creator without blocking cancellation or delivery to the Admin', async () => {
  const admin = await registerAdmin();
  const seller = await registerSalesman(admin);
  const order = await createOrder(
    seller,
    (await createShop(admin)).id,
    (await createProduct(admin)).id,
  );
  await request(app)
    .patch('/api/users/' + seller.id)
    .set('Cookie', admin.cookie)
    .send({ submissionId: randomUUID(), status: 'inactive' })
    .expect(200);
  await request(app)
    .post('/api/orders/public/cancel')
    .send({ submissionId: randomUUID(), token: publicTokenFrom(order) })
    .expect(200);
  const notices = await tenantRef(admin.tenantId)
    .collection('notifications')
    .where('type', '==', 'order_status')
    .get();
  expect(notices.docs.map((doc) => doc.get('userId'))).toEqual([admin.id]);
  await count(seller.cookie).expect(401);
  await count(admin.cookie).expect(200, { unreadCount: 2 });
});

it('compacts only read projections at 90 days in bounded batches and preserves unread work and the Shop audit', async () => {
  const admin = await registerAdmin();
  const seller = await registerSalesman(admin);
  const tenant = tenantRef(admin.tenantId);
  const notices = tenant.collection('notifications');
  await createShop(seller);
  const [row] = (await notices.get()).docs;
  const source = tenant.collection('auditLogs').doc(row.id);
  const audit = (await source.get()).data();
  expect(audit?.eventType).toBe('pending_approval');
  const now = Date.now();
  const cutoff = now - 90 * 86_400_000;
  await mark(admin.cookie, row.id);
  const batch = db.batch();
  batch.update(row.ref, { readAt: Timestamp.fromMillis(cutoff) });
  for (let i = 0; i < 100; i++) {
    const extra = notices.doc(randomUUID());
    batch.create(extra, {
      ...row.data(),
      id: extra.id,
      isRead: true,
      readAt: Timestamp.fromMillis(cutoff - 1),
    });
  }
  await batch.commit();
  await createShop(seller);
  await createShop(seller);
  const [recent] = (await list(admin.cookie, { isRead: 'false' }))
    .notifications;
  await mark(admin.cookie, recent.id);
  expect(await cleanupReadNotifications(now)).toBe(100);
  expect((await row.ref.get()).exists).toBe(true);
  expect(await cleanupReadNotifications(now)).toBe(1);
  expect(await cleanupReadNotifications(now)).toBe(0);
  expect((await row.ref.get()).exists).toBe(false);
  expect((await source.get()).data()).toEqual(audit);
  const page = await list(admin.cookie);
  expect(page.notifications).toHaveLength(2);
  expect(page.unreadCount).toBe(1);
  expect(page.notifications).toContainEqual({ ...recent, isRead: true });
});
