import { randomUUID } from 'node:crypto';
import { tenantClosingSchema, tenantClosureSchema } from '@sales-app/shared';
import { getAuth } from 'firebase-admin/auth';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { db, firebaseApp } from '../db/connection.js';
import { identityKey, membershipRef, tenantRef } from '../db/schema.js';
import {
  eraseMember,
  offboardSalesman,
} from '../services/identity-erasure.service.js';
import {
  emailRef,
  invitations,
  usernameRef,
} from '../services/membership.service.js';
import { cancelPublicOrder } from '../services/order.service.js';
import {
  recordPayment,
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
import {
  createOrder,
  createProduct,
  createShop,
  publicTokenFrom,
  registerAdmin,
  registerSalesman,
  session,
  signIn,
  type Actor,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';
import { providerCallback } from './helpers/providers.js';

const day = 86_400_000;
const closurePath = '/api/tenant/closure';
const confirmed = () => ({
  submissionId: randomUUID(),
  confirm: true as const,
});
const post = (cookie: string, path: string, input: object) =>
  request(app).post(path).set('Cookie', cookie).send(input);
const profile = (cookie: string) =>
  request(app).get('/api/users/me').set('Cookie', cookie);
const offboard = (admin: Actor, id: string, input: object = confirmed()) =>
  post(admin.cookie, '/api/users/' + id + '/offboard', input);
const changeStatus = (admin: Actor, id: string, status: string) =>
  request(app)
    .patch('/api/users/' + id)
    .set('Cookie', admin.cookie)
    .send({ submissionId: randomUUID(), status });
const cancel = (cookie: string, input: object) =>
  post(cookie, closurePath + '/cancel', input);
const memberTarget = (user: Actor) =>
  ({ kind: 'member', tenantId: user.tenantId, id: user.id }) as const;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Permanent Salesman offboarding', () => {
  it('revokes sessions immediately, survives a failed Firebase deletion and replays the purge after restore', async () => {
    const admin = await registerAdmin();
    const seller = await registerSalesman(admin);
    const second = await signIn(seller.email);
    const member = (await membershipRef(seller.id).get()).data()!;
    const accounts = db.collection('accounts').where('userId', '==', seller.id);
    const sessions = db.collection('sessions').where('userId', '==', seller.id);
    const identity = [
      membershipRef(seller.id),
      emailRef(member.email),
      usernameRef(member.username),
      db.doc('identityIds/' + identityKey(member.email)),
      db.doc('users/' + member.id),
      ...(await sessions.get()).docs.map((doc) => doc.ref),
      ...(await accounts.get()).docs.map((doc) => doc.ref),
    ];
    const snapshot = await db.getAll(...identity);
    expect(snapshot.every((doc) => doc.exists)).toBe(true);
    const input = confirmed();
    await offboard(admin, seller.id, input).expect(200, { success: true });
    for (const cookie of [seller.cookie, second]) {
      await profile(cookie).expect(401);
      await post(cookie, '/auth/firebase-token', {}).expect(401);
    }
    expect((await sessions.get()).empty).toBe(true);
    expect(
      (await providerCallback(seller.email, 'google')).headers.location,
    ).toContain('error=');
    const team = await request(app)
      .get('/api/users')
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(team.body.salesmen).toEqual([]);
    await changeStatus(admin, seller.id, 'active').expect(404);
    await offboard(admin, seller.id, input).expect(200, { success: true });

    const key = retentionKey(memberTarget(seller));
    const now = (await retentionJobs.doc(key).get()).get('dueAt');
    const failure = vi
      .spyOn(getAuth(firebaseApp), 'deleteUser')
      .mockRejectedValueOnce(new Error('Provider unavailable'));
    await expect(runRetentionBatch(now)).rejects.toThrow(
      'Retention work failed',
    );
    expect(failure).toHaveBeenCalledWith(seller.id);
    expect((await retentionReceipts.doc(key).get()).exists).toBe(false);
    expect((await membershipRef(seller.id).get()).get('status')).toBe(
      'offboarding',
    );
    const retry = new Date(Date.parse(now) + 5 * 60_000).toISOString();
    await runRetentionBatch(retry);
    expect((await retentionJobs.doc(key).get()).exists).toBe(false);
    expect((await retentionReceipts.doc(key).get()).data()).toEqual({
      ...memberTarget(seller),
      completedAt: retry,
    });
    expect((await db.getAll(...identity)).every((doc) => !doc.exists)).toBe(
      true,
    );
    const former = tenantRef(admin.tenantId)
      .collection('formerMembers')
      .doc(seller.id);
    expect((await former.get()).data()).toEqual({
      id: seller.id,
      role: 'salesman',
    });
    await offboard(admin, seller.id, input).expect(200, { success: true });
    await changeStatus(admin, seller.id, 'active').expect(404);

    const restore = db.batch();
    for (const doc of snapshot) restore.set(doc.ref, doc.data()!);
    restore.delete(former);
    restore.set(db.doc('retentionControl/restore'), {
      snapshotAt: now,
      receiptCount: 1,
      sealCount: 0,
    });
    await restore.commit();
    await replayRetention(retry);
    expect((await db.getAll(...identity)).every((doc) => !doc.exists)).toBe(
      true,
    );
    await profile(seller.cookie).expect(401);
    await profile(admin.cookie).expect(200);
    const fresh = await profile(await signIn(seller.email)).expect(403);
    expect(fresh.body.code).toBe('MEMBERSHIP_REQUIRED');
    expect(fresh.body.identityId).not.toBe(seller.id);
  });

  it('replays snapshots taken before invitation acceptance and before the first provider login', async () => {
    const admin = await registerAdmin();
    const outsider = await registerAdmin();
    const email = randomUUID() + '@example.org';
    const invite = async (owner: Actor, recipient: string) =>
      (
        await post(owner.cookie, '/api/users/generate-invite', {
          submissionId: randomUUID(),
          email: recipient,
        }).expect(200)
      ).body;
    const accepted = await invite(admin, email);
    const foreign = await invite(outsider, email);
    const unrelated = await invite(admin, randomUUID() + '@example.org');
    const invitation = await invitations.doc(accepted.id).get();
    const token = new URL(accepted.inviteUrl).hash.slice(1);
    const cookie = await signIn(email);
    const { identityId: id } = (await profile(cookie).expect(403)).body;
    const provider = await db.getAll(
      db.doc('users/' + id),
      db.doc('identityIds/' + identityKey(email)),
      ...(
        await db.collection('sessions').where('userId', '==', id).get()
      ).docs.map((doc) => doc.ref),
      ...(
        await db.collection('accounts').where('userId', '==', id).get()
      ).docs.map((doc) => doc.ref),
    );
    expect(provider).toHaveLength(4);
    const snapshotAt = new Date().toISOString();
    const { body } = await post(cookie, '/auth/register-salesman', {
      username: randomUUID(),
      token,
    }).expect(201);
    expect(body).not.toHaveProperty('invitationId');
    await offboard(admin, id).expect(200);
    const completedAt = new Date(Date.now() + day).toISOString();
    await runRetentionBatch(completedAt);
    const target = { kind: 'member', tenantId: admin.tenantId, id } as const;
    const receipt = await retentionReceipts.doc(retentionKey(target)).get();
    expect((await membershipRef(id).get()).exists).toBe(false);
    for (const records of [[...provider, invitation], [invitation]]) {
      const restore = db.batch();
      restore.delete(
        tenantRef(admin.tenantId).collection('formerMembers').doc(id),
      );
      for (const doc of records) restore.set(doc.ref, doc.data()!);
      restore.set(db.doc('retentionControl/restore'), {
        snapshotAt,
        receiptCount: (await retentionReceipts.count().get()).data().count,
        sealCount: 0,
      });
      await restore.commit();
      await replayRetention(completedAt);
      for (const doc of records)
        expect((await doc.ref.get()).exists).toBe(false);
      await profile(cookie).expect(401);
    }
    expect(receipt.data()).toEqual({
      ...target,
      invitationId: accepted.id,
      completedAt,
    });
    const fresh = await signIn(email);
    await post(fresh, '/auth/verify-invite', { token }).expect(410);
    expect((await profile(fresh).expect(403)).body.identityId).not.toBe(id);
    await expect(
      eraseMember(admin.tenantId, id, completedAt, true, foreign.id),
    ).rejects.toThrow('scope');
    for (const other of [foreign, unrelated])
      expect((await invitations.doc(other.id).get()).exists).toBe(true);
    await profile(outsider.cookie).expect(200);
  });

  it('keeps reversible deactivation distinct and preserves the financial ledger and opaque Creator', async () => {
    const admin = await registerAdmin();
    const seller = await registerSalesman(admin);
    const shop = await createShop(admin);
    const product = await createProduct(admin);
    const order = await createOrder(seller, shop.id, product.id);
    const actor = session(seller, 'salesman');
    await recordPayment(actor, order.id, {
      submissionId: randomUUID(),
      paymentMethod: 'cash',
      amountPaid: '12.00',
    });
    await cancelPublicOrder({
      submissionId: randomUUID(),
      token: publicTokenFrom(order),
    });
    await recordRefund(actor, order.id, {
      expectedVersion: 3,
      submissionId: randomUUID(),
      refundMethod: 'cash',
      amount: '12.00',
    });
    const detail = () =>
      request(app)
        .get('/api/orders/' + order.id)
        .set('Cookie', admin.cookie);
    const before = (await detail().expect(200)).body;
    expect(before).toMatchObject({
      createdByUserId: seller.id,
      creatorName: seller.email.split('@')[0],
      payments: [{ recordedByUserId: seller.id }],
      refunds: [{ recordedByUserId: seller.id }],
    });
    await changeStatus(admin, seller.id, 'inactive').expect(200);
    expect((await membershipRef(seller.id).get()).get('email')).toBe(
      seller.email,
    );
    await changeStatus(admin, seller.id, 'active').expect(200);
    const newCookie = await signIn(seller.email);
    await profile(newCookie).expect(200);
    await changeStatus(admin, seller.id, 'inactive').expect(200);
    await detail().expect(200, before);
    await offboard(admin, seller.id).expect(200);
    const pseudonymized = {
      ...before,
      creatorName: 'Former Salesman',
      payments: [{ ...before.payments[0], recordedByName: 'Former Salesman' }],
      refunds: [{ ...before.refunds[0], recordedByName: 'Former Salesman' }],
    };
    await detail().expect(200, pseudonymized);
    await changeStatus(admin, seller.id, 'active').expect(404);
    await eraseMember(
      admin.tenantId,
      seller.id,
      new Date().toISOString(),
      false,
    );
    await detail().expect(200, pseudonymized);
    await profile(newCookie).expect(401);
  });

  it('removes Apple bindings and invitations only for the target Tenant and releases reservations', async () => {
    const admin = await registerAdmin();
    const outsider = await registerAdmin();
    const username = randomUUID();
    const email = username + '@example.test';
    const create = { submissionId: randomUUID(), username, email };
    const { body: member } = await post(
      admin.cookie,
      '/api/users',
      create,
    ).expect(201);
    await profile(await signIn(email, 'apple')).expect(200);
    const own = invitations.doc(randomUUID());
    const foreign = invitations.doc(randomUUID());
    const expired = {
      email,
      expiresAt: new Date(0).toISOString(),
      tokenHash: randomUUID(),
    };
    await own.set({ ...expired, id: own.id, tenantId: admin.tenantId });
    await foreign.set({
      ...expired,
      id: foreign.id,
      tenantId: outsider.tenantId,
    });
    const accounts = db.collection('accounts').where('userId', '==', member.id);
    expect((await accounts.get()).docs[0].get('providerId')).toBe('apple');
    await offboard(admin, member.id).expect(200);
    expect((await own.get()).exists).toBe(false);
    expect((await foreign.get()).exists).toBe(true);
    await post(admin.cookie, '/api/users', create).expect(404);
    expect(
      await eraseMember(
        admin.tenantId,
        member.id,
        new Date().toISOString(),
        false,
      ),
    ).toBe(true);
    expect((await accounts.get()).empty).toBe(true);
    expect((await foreign.get()).exists).toBe(true);
    const replacement = await post(outsider.cookie, '/api/users', {
      ...create,
      submissionId: randomUUID(),
    }).expect(201);
    expect(replacement.body.id).not.toBe(member.id);
    await eraseMember(
      admin.tenantId,
      member.id,
      new Date().toISOString(),
      true,
    );
    expect((await emailRef(email).get()).get('userId')).toBe(
      replacement.body.id,
    );
    expect((await usernameRef(username).get()).get('userId')).toBe(
      replacement.body.id,
    );
    expect(
      (await db.doc('identityIds/' + identityKey(email)).get()).get('id'),
    ).toBe(replacement.body.id);
  });

  it('rejects stale roles, the sole Admin, postbacks for a different target and forged worker scope', async () => {
    const admin = await registerAdmin();
    const seller = await registerSalesman(admin);
    const outsider = await registerAdmin();
    await offboard(seller, seller.id).expect(403);
    await offboard(admin, admin.id).expect(400);
    await offboard(outsider, seller.id).expect(404);
    await offboard(admin, seller.id, {
      ...confirmed(),
      legalHold: false,
    }).expect(400);
    const now = new Date().toISOString();
    const purge = vi.spyOn(getAuth(firebaseApp), 'deleteUser');
    await expect(
      eraseMember(admin.tenantId, admin.id, now, true),
    ).rejects.toThrow('scope');
    await expect(
      eraseMember(outsider.tenantId, seller.id, now, true),
    ).rejects.toThrow('scope');
    await expect(
      eraseMember(admin.tenantId, seller.id, now, false),
    ).rejects.toThrow('scope');
    expect(purge).not.toHaveBeenCalled();
    const input = confirmed();
    await offboard(admin, seller.id, input).expect(200);
    await offboard(admin, admin.id, input).expect(409);
    await membershipRef(admin.id).update({ role: 'salesman' });
    await expect(
      offboardSalesman(session(admin, 'admin'), seller.id, input),
    ).rejects.toMatchObject({ status: 401 });
  });
});

describe('Restricted Tenant closure', () => {
  it('allows only the verified sole Admin and only explicit, server-scoped requests', async () => {
    const admin = await registerAdmin();
    const seller = await registerSalesman(admin);
    for (const body of [
      { submissionId: randomUUID() },
      { ...confirmed(), tenantId: randomUUID() },
      { ...confirmed(), eraseAfter: new Date().toISOString() },
    ])
      await post(admin.cookie, closurePath, body).expect(400);
    await post(seller.cookie, closurePath, confirmed()).expect(403);
    await membershipRef(seller.id).update({ role: 'admin' });
    await post(seller.cookie, closurePath, confirmed()).expect(403);
    await cancel(seller.cookie, {
      submissionId: randomUUID(),
      closureId: randomUUID(),
    }).expect(403);
    await post(admin.cookie, closurePath, confirmed())
      .set('X-Expected-User', seller.id)
      .expect(401);
    await profile(admin.cookie).expect(200);
  });

  it('closes public links and existing sessions, exposes only recovery and rejects stale requests after cancellation', async () => {
    const admin = await registerAdmin();
    const seller = await registerSalesman(admin);
    const outsider = await registerAdmin();
    const extra = await signIn(admin.email);
    const shop = await createShop(admin);
    const product = await createProduct(admin);
    const token = publicTokenFrom(
      await createOrder(seller, shop.id, product.id),
    );
    const link = () => request(app).get('/api/orders/public/' + token);
    await link().expect(200);
    const input = confirmed();
    const result = await post(admin.cookie, closurePath, input).expect(200);
    const closure = tenantClosureSchema.parse(result.body);
    expect(
      Date.parse(closure.eraseAfter) - Date.parse(closure.closureRequestedAt),
    ).toBe(30 * day);
    const job = retentionJobs.doc(
      retentionKey({
        kind: 'tenant',
        tenantId: admin.tenantId,
        id: admin.tenantId,
      }),
    );
    expect((await job.get()).get('dueAt')).toBe(closure.eraseAfter);
    for (const cookie of [seller.cookie, admin.cookie, extra])
      await profile(cookie).expect(401);
    await link().expect(404);
    await request(app)
      .post('/api/orders/public/cancel')
      .send({ token, submissionId: randomUUID() })
      .expect(404);
    expect(
      (await providerCallback(seller.email, 'google')).headers.location,
    ).toContain('error=');

    const cookie = await signIn(admin.email);
    const recovery = tenantClosingSchema.parse(
      (await profile(cookie).expect(403)).body,
    );
    expect(recovery).toMatchObject({
      code: 'TENANT_CLOSING',
      identityId: admin.id,
      ...closure,
    });
    await post(cookie, '/auth/firebase-token', {}).expect(403);
    await request(app).get('/api/orders').set('Cookie', cookie).expect(403);
    for (const path of ['/api/users/me/security', '/api/tenant/settings'])
      await request(app).get(path).set('Cookie', cookie).expect(403, recovery);
    await post(cookie, '/api/users/me/revoke-other-sessions', {
      submissionId: randomUUID(),
    }).expect(403, recovery);
    await request(app)
      .patch('/api/tenant/settings')
      .set('Cookie', cookie)
      .send({ submissionId: randomUUID(), visitSessionTimeoutMinutes: 5 })
      .expect(403, recovery);
    await request(app)
      .get(closurePath)
      .set('Cookie', cookie)
      .expect(200, closure);
    await post(cookie, closurePath, input).expect(200, closure);
    await post(cookie, closurePath, confirmed()).expect(409);
    const undo = { submissionId: randomUUID(), closureId: closure.closureId };
    await cancel(cookie, undo).set('X-Expected-User', outsider.id).expect(401);
    await cancel(outsider.cookie, undo).expect(409);
    await cancel(cookie, { ...undo, closureId: randomUUID() }).expect(409);
    await membershipRef(admin.id).update({ role: 'salesman' });
    await cancel(cookie, undo).expect(403);
    await membershipRef(admin.id).update({ role: 'admin' });
    await cancel(cookie, undo).expect(200, { success: true });
    await cancel(cookie, undo).expect(200, { success: true });
    expect((await job.get()).exists).toBe(false);
    await post(cookie, closurePath, input).expect(409);
    await link().expect(200);
    await profile(cookie).expect(200);
    await profile(seller.cookie).expect(401);
    await profile(await signIn(seller.email)).expect(200);
    await post(cookie, closurePath, confirmed()).expect(200);
    await cancel(await signIn(admin.email), undo).expect(409);
    expect((await job.get()).exists).toBe(true);
  });

  it.each([-1, 0])(
    'checks cancellation at the 30-day boundary plus %i ms',
    async (offset) => {
      const admin = await registerAdmin();
      const { body: closure } = await post(
        admin.cookie,
        closurePath,
        confirmed(),
      ).expect(200);
      const deadline = Date.parse(closure.eraseAfter);
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(deadline - 1000);
      const cookie = await signIn(admin.email);
      vi.setSystemTime(deadline + offset);
      await cancel(cookie, {
        submissionId: randomUUID(),
        closureId: closure.closureId,
      }).expect(offset < 0 ? 200 : 409);
      expect((await tenantRef(admin.tenantId).get()).get('status')).toBe(
        offset < 0 ? 'active' : 'closing',
      );
      if (offset === 0) {
        await profile(cookie).expect(401);
        await request(app).get(closurePath).set('Cookie', cookie).expect(404);
      }
    },
  );
});
