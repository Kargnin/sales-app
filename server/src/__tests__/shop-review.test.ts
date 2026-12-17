import { randomUUID } from 'node:crypto';
import { notificationListSchema, shopReviewSchema } from '@sales-app/shared';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { tenantRef } from '../db/schema.js';
import { eraseMember } from '../services/identity-erasure.service.js';
import {
  type Actor,
  createShop,
  registerAdmin,
  registerSalesman,
  signIn,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';

describe('Admin Shop review', () => {
  let admin: Actor, seller: Actor, outsider: Actor;
  beforeAll(async () => {
    admin = await registerAdmin();
    seller = await registerSalesman(admin);
    outsider = await registerAdmin();
  });

  const review = (id: string, user = admin) =>
    request(app)
      .get('/api/shops/' + id + '/review')
      .set('Cookie', user.cookie);
  const act = (
    id: string,
    action: string,
    body: object,
    cookie = admin.cookie,
  ) =>
    request(app)
      .post('/api/shops/' + id + '/' + action)
      .set('Cookie', cookie)
      .send(body);
  const command = (expectedVersion: number) => ({
    submissionId: randomUUID(),
    expectedVersion,
  });
  const queue = (user: Actor) =>
    request(app)
      .get('/api/shops')
      .query({ approvalStatus: 'pending_approval', search: 'Bazaar', limit: 1 })
      .set('Cookie', user.cookie)
      .expect(200);

  it('counts only pending unarchived Shops and restricts evidence and history to the Tenant Admin', async () => {
    const first = await createShop(seller, 'Bazaar A');
    const second = await createShop(seller, 'Bazaar B');
    await createShop(admin, 'Bazaar C');
    await createShop(seller, 'Market');
    expect((await queue(admin)).body.pagination.totalCount).toBe(2);
    expect((await queue(outsider)).body.pagination.totalCount).toBe(0);
    await act(second.id, 'archive', command(1)).expect(200);
    const { body } = await queue(admin);
    expect(body.shops).toEqual([first]);
    expect(body.pagination.totalCount).toBe(1);
    await review(first.id, seller).expect(403);
    await review(first.id, outsider).expect(404);
    await review(first.id).query({ limit: 101 }).expect(400);
    await review(first.id).query({ shopId: second.id }).expect(400);
    const archived = (await review(second.id).expect(200)).body;
    expect(archived.shop.archivedAt).not.toBeNull();
    expect(archived.history[0].eventType).toBe('archived');
    await act(second.id, 'approve', command(archived.shop.version)).expect(409);
    await act(first.id, 'reject', {
      ...command(1),
      reason: 'Wrong phone',
    }).expect(200);
    expect((await queue(admin)).body.pagination.totalCount).toBe(0);
  });

  it('returns the current revision and the last rejection even beyond the visible page after resubmission', async () => {
    const original = await createShop(seller);
    const { id } = original;
    const reason = 'Confirm the location';
    const rejection = { ...command(1), reason };
    await act(id, 'reject', rejection).expect(200);
    await act(id, 'reject', rejection).expect(200);
    const proposal = {
      source: 'device_current',
      requestedAccuracy: 'high',
      latitude: 19,
      longitude: 73,
      reportedHorizontalAccuracyM: 17,
      permissionPrecision: 'precise',
      mockedSignal: 'not_mocked',
      fixTime: new Date().toISOString(),
    };
    await request(app)
      .patch('/api/shops/' + id)
      .set('Cookie', seller.cookie)
      .send({ ...command(2), referenceLocation: proposal })
      .expect(200);
    const { body: current } = await act(
      id,
      'resubmit',
      command(3),
      seller.cookie,
    ).expect(200);
    const first = shopReviewSchema.parse(
      (await review(id).query({ limit: 2 }).expect(200)).body,
    );
    const salesName = seller.email.split('@')[0];
    expect(first).toMatchObject({
      shop: current,
      registeredByName: salesName,
      lastRejectionReason: reason,
      history: [
        { eventType: 'resubmitted', version: 4, actorName: salesName },
        { eventType: 'edited', version: 3, actorName: salesName },
      ],
      pagination: { totalCount: 4, currentPage: 1 },
    });
    expect(first.shop.referenceLocation).toMatchObject({
      ...proposal,
      revisionNumber: 2,
      trustStatus: 'untrusted',
      confirmationStatus: 'pending',
    });
    const previous = await tenantRef(admin.tenantId)
      .collection('shopReferenceLocationRevisions')
      .doc(original.currentReferenceLocationRevisionId)
      .get();
    expect(previous.data()).toEqual(original.referenceLocation);
    const next = { limit: 2, cursor: first.pagination.nextCursor };
    const { body } = await review(id).query(next).expect(200);
    expect(body.history).toMatchObject([
      {
        eventType: 'rejected',
        actorName: admin.email.split('@')[0],
        reason,
        cancelledOrderCount: 0,
      },
      { eventType: 'pending_approval', actorUserId: seller.id, reason: null },
    ]);
    expect(body.pagination.nextCursor).toBeNull();
    await review((await createShop(admin)).id)
      .query(next)
      .expect(400);
    const stale = await act(id, 'approve', command(1)).expect(409);
    expect(stale.body.current).toEqual(current);
    const approval = command(4);
    const approved = await act(id, 'approve', approval).expect(200);
    await act(id, 'approve', approval).expect(200, approved.body);
    expect(approved.body.referenceLocation).toEqual(current.referenceLocation);
    const inbox = await request(app)
      .get('/api/notifications')
      .set('Cookie', seller.cookie)
      .expect(200);
    const notices = notificationListSchema
      .parse(inbox.body)
      .notifications.filter((n) => n.relatedEntityId === id);
    expect(notices.map((n) => n.destination)).toEqual([
      'shop_detail',
      'shop_detail',
    ]);
    for (const value of [
      reason,
      seller.id,
      current.primaryPhone,
      proposal.fixTime,
    ])
      expect(JSON.stringify(notices)).not.toContain(value);
  });

  it('records a single decision when two sessions compete at the same version', async () => {
    const { id } = await createShop(seller);
    const second = await signIn(admin.email);
    const results = await Promise.all([
      act(id, 'approve', command(1)),
      act(id, 'reject', { ...command(1), reason: 'Incorrect phone' }, second),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const { body } = await review(id).expect(200);
    expect(body.shop).toEqual(results.find((r) => r.status === 200)!.body);
    expect(body.shop).toEqual(
      results.find((r) => r.status === 409)!.body.current,
    );
    expect(body.history).toMatchObject([
      { eventType: body.shop.approvalStatus, version: 2 },
      { eventType: 'pending_approval', version: 1 },
    ]);
    const notices = await tenantRef(admin.tenantId)
      .collection('notifications')
      .where('relatedEntityId', '==', id)
      .where('userId', '==', seller.id)
      .get();
    expect(notices.size).toBe(1);
  });

  it('keeps registration provenance without the name of an offboarded Salesman', async () => {
    const former = await registerSalesman(admin);
    const { id } = await createShop(former);
    await request(app)
      .post('/api/users/' + former.id + '/offboard')
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), confirm: true })
      .expect(200);
    const hidden = async () => {
      const { body } = await review(id).expect(200);
      expect(body).toMatchObject({
        registeredByName: 'Former Salesman',
        history: [{ actorName: 'Former Salesman', actorUserId: former.id }],
      });
      expect(JSON.stringify(body)).not.toContain(former.email.split('@')[0]);
    };
    await hidden();
    await eraseMember(
      admin.tenantId,
      former.id,
      new Date().toISOString(),
      false,
    );
    await hidden();
  });
});
