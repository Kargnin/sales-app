import { randomUUID } from 'node:crypto';
import { GrpcStatus } from 'firebase-admin/firestore';
import request from 'supertest';
import { afterEach, expect, it, vi } from 'vitest';
import { db } from '../db/connection.js';
import { membershipRef, shops, tenantRef, type Shop } from '../db/schema.js';
import * as notifications from '../services/notification.service.js';
import {
  recordShopEvent,
  runShopNoticeBatch,
} from '../services/shop-events.js';
import {
  createShop,
  registerAdmin,
  registerSalesman,
  shopInput,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';

afterEach(() => vi.restoreAllMocks());

it('rolls the audit event and queued notice back with a failed Shop mutation', async () => {
  const admin = await registerAdmin();
  const salesman = await registerSalesman(admin);
  const shop: Shop = await createShop(salesman);
  const tenant = tenantRef(admin.tenantId);
  const failed = db.runTransaction(async (tx) => {
    recordShopEvent(tx, { ...shop, version: 2 }, admin.id, {
      eventType: 'approved',
    });
    const ref = shops(admin.tenantId).doc(shop.id);
    tx.create(ref, {
      ...shop,
      nameKey: shop.name.toLowerCase(),
      rejectionReason: null,
    });
  });
  await expect(failed).rejects.toMatchObject({
    code: GrpcStatus.ALREADY_EXISTS,
  });
  expect((await tenant.collection('auditLogs').get()).size).toBe(1);
  expect((await tenant.collection('shopNoticeOutbox').get()).empty).toBe(true);
});

it('acknowledges the Shop on a failed delivery, recovers once and preserves read state on replay', async () => {
  const admin = await registerAdmin();
  const salesman = await registerSalesman(admin);
  const tenant = tenantRef(admin.tenantId);
  const notices = tenant.collection('notifications');
  const queue = tenant.collection('shopNoticeOutbox');
  const input = { submissionId: randomUUID(), ...shopInput };
  const submit = () =>
    request(app).post('/api/shops').set('Cookie', salesman.cookie).send(input);
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const write = notifications.notifyUser;
  vi.spyOn(notifications, 'notifyUser').mockImplementationOnce((...args) => {
    write(...args);
    throw new Error(shopInput.primaryPhone);
  });
  const { body: shop } = await submit().expect(201);
  expect(log.mock.calls).toEqual([
    ['Shop notification delivery failed. Will retry.'],
  ]);
  expect((await notices.get()).empty).toBe(true);
  const [event] = (await tenant.collection('auditLogs').get()).docs;
  const job = await queue.doc(event.id).get();
  expect(job.data()).toEqual({
    tenantId: admin.tenantId,
    userId: admin.id,
    role: 'admin',
    createdAt: shop.updatedAt,
    notice: {
      type: 'shop_approval',
      relatedEntityId: shop.id,
      title: 'Shop needs approval',
      message: shop.name + ' has been submitted for review.',
    },
  });
  expect(JSON.stringify(event.data())).not.toContain(shop.primaryPhone);
  await Promise.all([runShopNoticeBatch(), runShopNoticeBatch()]);
  expect((await queue.get()).empty).toBe(true);
  const delivered = notices.doc(event.id);
  expect((await delivered.get()).data()).toMatchObject({
    ...job.get('notice'),
    userId: admin.id,
    createdAt: shop.updatedAt,
    isRead: false,
  });
  await request(app)
    .patch('/api/notifications/' + event.id + '/read')
    .set('Cookie', admin.cookie)
    .expect(200);
  await submit().expect(201, shop);
  await runShopNoticeBatch();
  expect((await notices.get()).size).toBe(1);
  expect((await delivered.get()).get('isRead')).toBe(true);
  expect((await event.ref.get()).data()).toEqual(event.data());
  expect(log).toHaveBeenCalledTimes(1);
});

it.each(['inactive', 'other Tenant', 'closing Tenant'])(
  'checks the recipient again after interruption (%s)',
  async (state) => {
    const admin = await registerAdmin();
    const salesman = await registerSalesman(admin);
    const tenant = tenantRef(admin.tenantId);
    const shop = await createShop(salesman);
    const reason = 'Correct the registered phone';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(notifications, 'notifyUser').mockImplementationOnce(() => {
      throw new Error('Interrupted');
    });
    await request(app)
      .post('/api/shops/' + shop.id + '/reject')
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), expectedVersion: 1, reason })
      .expect(200);
    const queue = tenant.collection('shopNoticeOutbox');
    const [job] = (await queue.get()).docs;
    expect(job.get('userId')).toBe(salesman.id);
    expect(JSON.stringify(job.data())).not.toContain(reason);
    const member = membershipRef(salesman.id);
    if (state === 'other Tenant')
      await member.update({ tenantId: (await registerAdmin()).tenantId });
    if (state === 'inactive') await member.update({ status: 'inactive' });
    if (state === 'closing Tenant') await tenant.update({ status: 'closing' });
    await runShopNoticeBatch();
    expect((await queue.get()).empty).toBe(true);
    expect((await tenant.collection('notifications').get()).size).toBe(1);
    expect(
      (await tenant.collection('auditLogs').doc(job.id).get()).get('reason'),
    ).toBe(reason);
  },
);

it('recovers only the oldest 25 queued notices per pass', async () => {
  const admin = await registerAdmin();
  const salesman = await registerSalesman(admin);
  const tenant = tenantRef(admin.tenantId);
  const shop: Shop = await createShop(admin);
  const ids = Array.from({ length: 26 }, () => randomUUID());
  await db.runTransaction(async (tx) => {
    ids.forEach((id, index) =>
      recordShopEvent(
        tx,
        {
          ...shop,
          id,
          registeredByUserId: salesman.id,
          updatedAt: new Date(index).toISOString(),
        },
        admin.id,
        { eventType: 'pending_approval' },
      ),
    );
  });
  await runShopNoticeBatch();
  const queue = tenant.collection('shopNoticeOutbox');
  expect(
    (await queue.get()).docs.map((job) => job.get('notice.relatedEntityId')),
  ).toEqual([ids[25]]);
  await runShopNoticeBatch();
  expect((await queue.get()).empty).toBe(true);
  expect((await tenant.collection('notifications').get()).size).toBe(26);
});
