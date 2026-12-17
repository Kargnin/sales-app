import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, expect, it, vi } from 'vitest';
import { db } from '../db/connection.js';
import { membershipRef, tenantRef } from '../db/schema.js';
import {
  correctPayment,
  recordRefund,
} from '../services/order-finance.service.js';
import {
  retentionJobs,
  retentionKey,
  retentionReceipts,
} from '../services/retention.js';
import {
  replayRetention,
  runRetentionBatch,
} from '../services/retention-worker.js';
import { eraseTenant, expireSeal } from '../services/tenant-erasure.service.js';
import { visitPhotoStore } from '../services/visit-photo-store.js';
import { updateVisitRetention } from '../services/visit-photo.service.js';
import { app } from './helpers/http.js';
import {
  createOrder,
  createProduct,
  createShop,
  publicTokenFrom,
  registerAdmin,
  registerSalesman,
  session,
  type Actor,
} from './helpers/fixtures.js';

const shift = (time: string, ms: number) =>
  new Date(Date.parse(time) + ms).toISOString();
const seals = (tenantId: string) =>
  db.collection('sealedRecords').where('tenantId', '==', tenantId);
const receipt = (tenantId: string) =>
  retentionReceipts.doc(
    retentionKey({ kind: 'tenant', tenantId, id: tenantId }),
  );

async function close(admin: Actor): Promise<string> {
  const { body } = await request(app)
    .post('/api/tenant/closure')
    .set('Cookie', admin.cookie)
    .send({ submissionId: randomUUID(), confirm: true })
    .expect(200);
  return body.eraseAfter;
}

async function evidence(tenantId: string, fields: object = {}) {
  const tenant = tenantRef(tenantId);
  const visit = tenant.collection('visits').doc(randomUUID());
  const photo = tenant.collection('visitPhotos').doc(randomUUID());
  const objectId = randomUUID();
  const key = 'visit-photos/' + tenantId + '/' + objectId;
  await visitPhotoStore.put(key, Buffer.from('synthetic evidence'));
  const batch = db.batch();
  batch.create(visit, {
    id: visit.id,
    tenantId,
    photoId: photo.id,
    reviewStatus: 'review_required',
    legalHold: false,
    disputeOpen: false,
    readings: [{ latitude: 19, longitude: 72 }],
    ...fields,
  });
  batch.create(photo, {
    tenantId,
    objectId,
    visitId: visit.id,
    state: 'attached',
  });
  await batch.commit();
  return { visit, photo, objectId, key };
}

afterEach(() => vi.restoreAllMocks());

it('waits 30 days, revokes public links and drains the nested ledger in bounded pages without touching another Tenant', async () => {
  const admin = await registerAdmin();
  const salesman = await registerSalesman(admin);
  const other = await registerAdmin();
  const tenantId = admin.tenantId;
  const tenant = tenantRef(tenantId);
  const order = await createOrder(
    salesman,
    (await createShop(admin)).id,
    (await createProduct(admin)).id,
  );
  const publicToken = publicTokenFrom(order);
  const publicUrl = '/api/orders/public/' + publicToken;
  const ref = tenant.collection('orders').doc(order.id);
  const payments = ref.collection('payments');
  const actor = session(admin, 'admin');
  const { body } = await request(app)
    .post('/api/orders/' + order.id + '/payments')
    .set('Cookie', admin.cookie)
    .send({
      submissionId: randomUUID(),
      amountPaid: '10',
      paymentMethod: 'upi',
    })
    .expect(201);
  await correctPayment(actor, order.id, body.payment.id, {
    expectedVersion: body.version,
    submissionId: randomUUID(),
    effectiveAmount: '9.00',
    reason: 'Keying error',
  });
  await request(app)
    .post('/api/orders/public/cancel')
    .send({ submissionId: randomUUID(), token: publicToken })
    .expect(200);
  await recordRefund(actor, order.id, {
    expectedVersion: 4,
    submissionId: randomUUID(),
    amount: '1.00',
    refundMethod: 'upi',
  });
  const otherPayment = tenantRef(other.tenantId)
    .collection('orders')
    .doc(order.id)
    .collection('payments')
    .doc(body.payment.id);
  const batch = db.batch();
  batch.create(otherPayment, { tenantId: other.tenantId, amountPaid: '5.00' });
  for (let i = 0; i < 10; i++)
    batch.create(payments.doc(randomUUID()), {
      tenantId,
      orderId: ref.id,
      amountPaid: '1.00',
    });
  const invite = db.collection('invitations').doc(randomUUID());
  batch.create(invite, { tenantId, email: 'invited@example.com' });
  const pending = tenant.collection('shopNoticeOutbox').doc(randomUUID());
  batch.create(pending, { tenantId, userId: admin.id });
  await batch.commit();
  const links = db.collection('orderLinks').where('tenantId', '==', tenantId);
  const notifications = tenant.collection('notifications');
  expect((await notifications.get()).size).toBe(3);
  expect((await links.get()).size).toBe(1);
  await request(app).get(publicUrl).expect(200);

  const due = await close(admin);
  await request(app).get(publicUrl).expect(404);
  const until = shift(due, 86_400_000);
  await ref.update({
    legalRetention: { category: 'test record', basis: 'test only', until },
  });
  expect(await eraseTenant(other.tenantId, due, false)).toBe('blocked');
  expect(await eraseTenant(tenantId, shift(due, -1), false)).toBe('blocked');
  expect((await payments.get()).size).toBe(11);
  await runRetentionBatch(due);
  expect((await payments.get()).size).toBe(1);
  expect((await tenant.get()).get('status')).toBe('closed');
  expect((await receipt(tenantId).get()).exists).toBe(false);
  expect((await links.get()).empty).toBe(true);
  expect((await invite.get()).exists).toBe(false);
  expect((await pending.get()).exists).toBe(false);
  expect((await notifications.get()).empty).toBe(true);
  expect((await ref.get()).exists).toBe(false);
  await Promise.all([runRetentionBatch(due), runRetentionBatch(due)]);
  expect((await receipt(tenantId).get()).data()).toEqual({
    tenantId,
    kind: 'tenant',
    id: tenantId,
    completedAt: due,
  });
  for (const doc of [
    tenant,
    membershipRef(admin.id),
    membershipRef(salesman.id),
  ])
    expect((await doc.get()).exists).toBe(false);
  for (const name of ['payments', 'refunds', 'corrections'])
    expect((await ref.collection(name).get()).empty).toBe(true);
  expect(await tenant.listCollections()).toHaveLength(0);
  expect((await otherPayment.get()).exists).toBe(true);
  expect((await membershipRef(other.id).get()).get('status')).toBe('active');
  const retained = await seals(tenantId).get();
  expect(retained.size).toBe(1);
  expect(retained.docs[0].get('source')).toBe(ref.path);
  await request(app)
    .get('/api/orders/' + order.id)
    .set('Cookie', other.cookie)
    .expect(404);
  await runRetentionBatch(until);
  expect((await seals(tenantId).get()).empty).toBe(true);
});

it('retries only unconfirmed photo cleanup and never lets a disputed Visit strand unrelated data', async () => {
  const admin = await registerAdmin();
  const { tenantId } = admin;
  const active = await evidence(tenantId);
  const disputed = await evidence(tenantId, { disputeOpen: true });
  const due = await close(admin);
  const remove = visitPhotoStore.remove;
  const calls = vi
    .spyOn(visitPhotoStore, 'remove')
    .mockImplementationOnce(async (key) => {
      await remove(key);
      throw new Error('Lost storage acknowledgement');
    });
  await expect(runRetentionBatch(due)).rejects.toThrow('Retention work failed');
  expect((await active.photo.get()).get('objectId')).toBe(active.objectId);
  expect((await receipt(tenantId).get()).exists).toBe(false);
  const retryAt = shift(due, 5 * 60_000);
  await runRetentionBatch(retryAt);
  expect(calls.mock.calls).toEqual([[active.key], [active.key]]);
  expect((await active.photo.get()).exists).toBe(false);
  expect((await disputed.visit.get()).exists).toBe(true);
  expect(await visitPhotoStore.get(disputed.key)).toBeTruthy();
  expect((await receipt(tenantId).get()).exists).toBe(false);
  await db.runTransaction((tx) =>
    updateVisitRetention(tx, tenantId, disputed.visit.id, {
      disputeOpen: false,
    }),
  );
  await runRetentionBatch(retryAt);
  await expect(visitPhotoStore.get(disputed.key)).rejects.toThrow();
  expect((await receipt(tenantId).get()).exists).toBe(true);
});

it('keeps expired and exactly due obligations on hold while erasing ordinary Visits and sealing current obligations', async () => {
  const admin = await registerAdmin();
  const { tenantId } = admin;
  const held = await evidence(tenantId, { legalHold: true });
  const disputed = await evidence(tenantId, { disputeOpen: true });
  const unheld = await evidence(tenantId);
  const current = await evidence(tenantId, { legalHold: true });
  const due = await close(admin);
  const obligation = (until: string) => ({
    category: 'test',
    basis: 'synthetic fixture',
    until,
  });
  const until = shift(due, 86_400_000);
  await held.visit.update({ legalRetention: obligation(shift(due, -1)) });
  await disputed.visit.update({ legalRetention: obligation(due) });
  await unheld.visit.update({ legalRetention: obligation(due) });
  await current.visit.update({ legalRetention: obligation(until) });

  await runRetentionBatch(due);
  expect((await unheld.visit.get()).exists).toBe(false);
  await expect(visitPhotoStore.get(unheld.key)).rejects.toThrow();
  await runRetentionBatch(due);
  for (const protectedVisit of [held, disputed]) {
    expect((await protectedVisit.visit.get()).exists).toBe(true);
    expect((await protectedVisit.photo.get()).get('state')).toBe('attached');
    expect(await visitPhotoStore.get(protectedVisit.key)).toBeTruthy();
  }
  const retained = await seals(tenantId).get();
  expect(retained.docs.map((doc) => doc.get('source'))).toEqual([
    current.visit.path,
  ]);
  await runRetentionBatch(due);
  const blocked = await retentionJobs.doc(receipt(tenantId).id).get();
  expect(blocked.get('dueAt')).toBe(shift(due, 60 * 60_000));
  expect((await receipt(tenantId).get()).exists).toBe(false);
  await db.runTransaction((tx) =>
    updateVisitRetention(
      tx,
      tenantId,
      held.visit.id,
      { legalHold: false },
      due,
    ),
  );
  await db.runTransaction((tx) =>
    updateVisitRetention(
      tx,
      tenantId,
      disputed.visit.id,
      {
        disputeOpen: false,
      },
      due,
    ),
  );
  await runRetentionBatch(due);
  expect((await receipt(tenantId).get()).exists).toBe(true);
  await expect(visitPhotoStore.get(held.key)).rejects.toThrow();
  await expect(visitPhotoStore.get(disputed.key)).rejects.toThrow();
  await runRetentionBatch(until);
  expect((await seals(tenantId).get()).empty).toBe(true);
});

it('requires a documented obligation, preserves the private seal during restore and retries deletion at its exact deadline', async () => {
  const admin = await registerAdmin();
  const { tenantId } = admin;
  const tenant = tenantRef(tenantId);
  const original = (await tenant.get()).data()!;
  const held = await evidence(tenantId, { legalHold: true });
  const due = await close(admin);
  const until = shift(due, 86_400_000);
  await runRetentionBatch(due);
  expect((await held.visit.get()).exists).toBe(true);
  expect((await seals(tenantId).get()).empty).toBe(true);
  const legalRetention = {
    category: 'synthetic fixture',
    basis: 'test obligation',
    until,
  };
  await held.visit.update({
    legalRetention: { ...legalRetention, basis: '  ' },
  });
  await expect(eraseTenant(tenantId, due, false)).rejects.toThrow();
  expect((await held.visit.get()).exists).toBe(true);
  expect((await seals(tenantId).get()).empty).toBe(true);
  await held.visit.update({ legalRetention });
  await runRetentionBatch(shift(due, 60 * 60_000));
  expect((await tenant.get()).exists).toBe(false);
  expect((await held.visit.get()).exists).toBe(false);
  expect((await held.photo.get()).exists).toBe(false);
  const [sealed] = (await seals(tenantId).get()).docs;
  expect(sealed.data()).toMatchObject({
    tenantId,
    legalRetention,
    source: held.visit.path,
    photo: { objectId: held.objectId },
  });
  await expect(
    expireSeal(randomUUID(), sealed.id, until, false),
  ).rejects.toThrow();
  expect(await expireSeal(tenantId, sealed.id, shift(until, -1), false)).toBe(
    'blocked',
  );

  // An older snapshot can still have the sealed object as a draft.
  await tenant.create(original);
  await held.photo.create({
    tenantId,
    objectId: held.objectId,
    state: 'ready',
  });
  await db.doc('retentionControl/restore').create({
    snapshotAt: shift(due, -1),
    receiptCount: (await retentionReceipts.count().get()).data().count,
    sealCount: 1,
  });
  await replayRetention(shift(until, -1));
  expect((await tenant.get()).exists).toBe(false);
  expect((await held.photo.get()).exists).toBe(false);
  expect(await visitPhotoStore.get(held.key)).toBeTruthy();
  expect((await seals(tenantId).get()).size).toBe(1);
  vi.spyOn(visitPhotoStore, 'remove').mockRejectedValueOnce(
    new Error('Storage down'),
  );
  await expect(runRetentionBatch(until)).rejects.toThrow(
    'Retention work failed',
  );
  expect((await sealed.ref.get()).exists).toBe(true);
  await runRetentionBatch(shift(until, 5 * 60_000));
  expect((await sealed.ref.get()).exists).toBe(false);
  await expect(visitPhotoStore.get(held.key)).rejects.toThrow();

  // Replaying the completed expiry against the old sealed copy is idempotent.
  await sealed.ref.create(sealed.data());
  expect(await expireSeal(tenantId, sealed.id, until, true)).toBe(true);
  expect((await sealed.ref.get()).exists).toBe(false);
});
