import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  inviteResponseSchema,
  RECENT_EXPIRED_INVITATIONS,
  salesmanSchema,
  teamSchema,
  userSchema,
} from '@sales-app/shared';
import { app } from './helpers/http.js';
import { config } from '../config.js';
import { db } from '../db/connection.js';
import { membershipRef, memberships, tenantRef } from '../db/schema.js';
import {
  type Actor,
  registerAdmin,
  registerSalesman,
  signIn,
} from './helpers/fixtures.js';

const nextEmail = () => randomUUID() + '@example.org';
const post = (cookie: string, path: string, input: object) =>
  request(app).post(path).set('Cookie', cookie).send(input);
const grant = (admin: Actor, email: string) =>
  post(admin.cookie, '/api/users/generate-invite', {
    submissionId: randomUUID(),
    email,
  });
const direct = (admin: Actor, email: string) =>
  post(admin.cookie, '/api/users', {
    submissionId: randomUUID(),
    email,
    username: randomUUID(),
  });
const manage = (actor: Actor, id: string, action: 'resend' | 'revoke') =>
  post(actor.cookie, '/api/users/invites/' + id + '/' + action, {
    submissionId: randomUUID(),
  });
const changeStatus = (
  admin: Actor,
  id: string,
  status: 'active' | 'inactive',
) =>
  request(app)
    .patch('/api/users/' + id)
    .set('Cookie', admin.cookie)
    .send({ submissionId: randomUUID(), status });
const accept = (cookie: string, token: string) =>
  post(cookie, '/auth/register-salesman', { token, username: randomUUID() });
const tokenFrom = (inviteUrl: string) => new URL(inviteUrl).hash.slice(1);

async function invite(admin: Actor, email: string) {
  const { body } = await grant(admin, email).expect(200);
  const invitation = inviteResponseSchema.parse(body);
  return { ...invitation, token: tokenFrom(invitation.inviteUrl) };
}

async function team(admin: Actor, query: object = {}) {
  const { body } = await request(app)
    .get('/api/users')
    .query(query)
    .set('Cookie', admin.cookie)
    .expect(200);
  return teamSchema.parse(body);
}

const detail = (actor: Actor, id: string) =>
  request(app)
    .get('/api/users/' + id)
    .set('Cookie', actor.cookie);

describe('Admin Team', () => {
  it('separates verified, pending and disabled Salesmen and reports whole-team counts on every page', async () => {
    const admin = await registerAdmin();
    const disabled = (await direct(admin, nextEmail()).expect(201)).body;
    await changeStatus(admin, disabled.id, 'inactive').expect(200);
    const active = await registerSalesman(admin);
    const pending = (await direct(admin, nextEmail()).expect(201)).body;
    const first = await team(admin, { limit: 1 });
    const second = await team(admin, {
      limit: 1,
      cursor: first.pagination.nextCursor,
    });
    const third = await team(admin, {
      limit: 1,
      cursor: second.pagination.nextCursor,
    });
    expect(third.pagination.nextCursor).toBeNull();
    const pages = [first, second, third];
    expect(pages.map((page) => page.salesmen[0].id).sort()).toEqual(
      [active.id, disabled.id, pending.id].sort(),
    );
    for (const page of pages) {
      expect(page).toMatchObject({
        admin: { id: admin.id },
        counts: { active: 1, pending: 1, inactive: 1 },
        maxSalesmen: 2,
        remainingSeats: 0,
        pagination: { totalCount: 3 },
      });
    }
    for (const [status, id] of [
      ['active', active.id],
      ['pending', pending.id],
      ['inactive', disabled.id],
    ]) {
      const filtered = await team(admin, { status });
      expect(filtered.salesmen.map((member) => member.id)).toEqual([id]);
      expect(filtered.pagination.totalCount).toBe(1);
      expect(filtered.counts).toEqual(first.counts);
    }
    const search = pending.username.toUpperCase().slice(0, 8);
    expect((await team(admin, { search, status: 'pending' })).salesmen).toEqual(
      [pending],
    );
    expect((await team(admin, { search, status: 'active' })).salesmen).toEqual(
      [],
    );
    const blocked = await changeStatus(admin, disabled.id, 'active').expect(
      409,
    );
    expect(blocked.body.current).toEqual({ remainingSeats: 0 });
    await request(app)
      .get('/api/users')
      .query({
        status: 'active',
        limit: 1,
        cursor: first.pagination.nextCursor,
      })
      .set('Cookie', admin.cookie)
      .expect(400);
  });

  it('exposes individual profiles only to their Admin, with phone-only editing and no permanent access after offboarding', async () => {
    const admin = await registerAdmin();
    const outsider = await registerAdmin();
    const seller = await registerSalesman(admin);
    const { body } = await detail(admin, seller.id).expect(200);
    const member = salesmanSchema.parse(body);
    expect(member).toMatchObject({
      id: seller.id,
      joinedBy: 'direct',
      pendingActivation: false,
    });
    await detail(seller, seller.id).expect(403);
    await detail(outsider, seller.id).expect(404);
    await detail(admin, admin.id).expect(400);
    await detail(admin, 'bad-id').expect(400);
    const edit = (fields: object) =>
      request(app)
        .patch('/api/users/' + seller.id)
        .set('Cookie', admin.cookie)
        .send({ submissionId: randomUUID(), ...fields });
    for (const phone of ['+91 98765 43210', null]) {
      await edit({ phone }).expect(200, { ...member, phone });
      await detail(admin, seller.id).expect(200, { ...member, phone });
    }
    for (const fields of [
      { tenantId: outsider.tenantId },
      { id: admin.id },
      { pendingActivation: false },
      { role: 'admin' },
      { email: admin.email },
    ])
      await edit({ phone: null, ...fields }).expect(400);
    await post(admin.cookie, '/api/users/' + seller.id + '/offboard', {
      submissionId: randomUUID(),
      confirm: true,
    }).expect(200);
    await detail(admin, seller.id).expect(404);
    expect(await team(admin)).toMatchObject({
      salesmen: [],
      counts: { active: 0, pending: 0, inactive: 0 },
      remainingSeats: 2,
    });
  });
});

describe('Verified Salesman invitations', () => {
  it('reconstructs the same current link on retry without storing a bearer token or consuming another seat', async () => {
    const admin = await registerAdmin();
    const tenant = tenantRef(admin.tenantId);
    const input = { email: nextEmail(), submissionId: randomUUID() };
    const create = () =>
      post(admin.cookie, '/api/users/generate-invite', input);
    const [{ body: issued }, retry] = await Promise.all([
      create().expect(200),
      create().expect(200),
    ]);
    expect(retry.body).toEqual(issued);
    await post(admin.cookie, '/api/users/generate-invite', {
      ...input,
      email: nextEmail(),
    }).expect(409);
    const path = '/api/users/invites/' + issued.id;
    const replacement = { submissionId: randomUUID() };
    const resend = () => post(admin.cookie, path + '/resend', replacement);
    const { body: second } = await resend().expect(200);
    expect(second.inviteUrl).not.toBe(issued.inviteUrl);
    await resend().expect(200, second);
    await create().expect(410);
    expect((await tenant.get()).get('teamVersion')).toBe(2);
    for (const { submissionId } of [input, replacement]) {
      const receipt = await tenant
        .collection('commandReceipts')
        .doc(submissionId)
        .get();
      expect(receipt.get('result')).toEqual({ id: issued.id });
      const stored = JSON.stringify(receipt.data());
      expect(stored).not.toContain(input.email);
      expect(stored).not.toContain(tokenFrom(issued.inviteUrl));
      expect(stored).not.toContain(tokenFrom(second.inviteUrl));
    }
    const removal = { submissionId: randomUUID() };
    const revoke = () => post(admin.cookie, path + '/revoke', removal);
    await revoke().expect(200, { success: true });
    await revoke().expect(200, { success: true });
    await resend().expect(404);
    expect((await team(admin)).invitations).toEqual([]);
  });

  it('does not recreate a member or repeat an old deactivation after access was restored', async () => {
    const admin = await registerAdmin();
    const input = {
      email: nextEmail(),
      username: randomUUID(),
      submissionId: randomUUID(),
    };
    const create = () => post(admin.cookie, '/api/users', input);
    const { body: member } = await create().expect(201);
    await create().expect(201, member);
    const edit = { submissionId: randomUUID(), status: 'inactive' };
    const patch = (body: object) =>
      request(app)
        .patch('/api/users/' + member.id)
        .set('Cookie', admin.cookie)
        .send(body);
    const { body: inactive } = await patch(edit).expect(200);
    await patch(edit).expect(200, inactive);
    await patch({ ...edit, status: 'active' }).expect(409);
    await changeStatus(admin, member.id, 'active').expect(200);
    const cookie = await signIn(member.email);
    const me = () => request(app).get('/api/users/me').set('Cookie', cookie);
    await me().expect(200);
    const restored = { ...member, pendingActivation: false };
    await patch(edit).expect(200, restored);
    await create().expect(201, restored);
    await me().expect(200);
    expect((await team(admin)).salesmen).toEqual([restored]);
  });

  it('keeps only a digest, binds the recipient and consumes the link exactly once under contention', async () => {
    const admin = await registerAdmin();
    const email = nextEmail();
    const { id, expiresAt, inviteUrl, token } = await invite(
      admin,
      ' ' + email.toUpperCase() + ' ',
    );
    expect(inviteUrl).toBe(config.PUBLIC_APP_ORIGIN + '/invite#' + token);
    const stored = (await db.collection('invitations').doc(id).get()).data();
    expect(stored).toEqual({
      id,
      email,
      expiresAt,
      tenantId: admin.tenantId,
      tokenHash: createHash('sha256').update(token).digest('hex'),
    });
    expect((await team(admin)).invitations).toEqual([{ id, email, expiresAt }]);
    await grant(admin, email).expect(409);
    await direct(admin, email).expect(409);
    await request(app).post('/auth/verify-invite').send({ token }).expect(401);
    const wrong = await signIn(nextEmail());
    const denied = await post(wrong, '/auth/verify-invite', { token }).expect(
      403,
    );
    expect(denied.text).not.toContain(email);
    expect(denied.text).not.toContain(admin.tenantId);
    await accept(wrong, token).expect(403);
    const cookie = await signIn(email);
    await post(cookie, '/auth/register-salesman', {
      token,
      username: randomUUID(),
      role: 'admin',
    }).expect(400);
    await post(cookie, '/auth/register-salesman', {
      token,
      username: randomUUID(),
      email: admin.email,
    }).expect(400);
    await post(cookie, '/auth/verify-invite', { token }).expect(200);
    const attempts = await Promise.all([
      accept(cookie, token),
      accept(cookie, token),
    ]);
    expect(attempts.map((r) => r.status).sort()).toEqual([201, 410]);
    const member = userSchema.parse(
      attempts.find((r) => r.status === 201)!.body,
    );
    expect(member).toMatchObject({
      role: 'salesman',
      tenantId: admin.tenantId,
      email,
    });
    const joined = await team(admin);
    expect(joined).toMatchObject({
      salesmen: [
        { id: member.id, joinedBy: 'invitation', pendingActivation: false },
      ],
      counts: { active: 1, pending: 0, inactive: 0 },
      invitations: [],
      remainingSeats: 1,
    });
    await detail(admin, member.id).expect(200, joined.salesmen[0]);
    await manage(admin, id, 'resend').expect(404);
    await post(cookie, '/auth/verify-invite', { token }).expect(410);
    await accept(cookie, token).expect(410);
    // A lost acknowledgement is reconciled through the verified membership.
    await request(app)
      .get('/api/users/me')
      .set('Cookie', cookie)
      .expect(200, member);
    await grant(admin, email).expect(409);
  });

  it('restricts resend and revoke to the issuing Admin and invalidates every replaced link', async () => {
    const admin = await registerAdmin();
    const outsider = await registerAdmin();
    const seller = await registerSalesman(admin);
    const email = nextEmail();
    const { id, token } = await invite(admin, email);
    const cookie = await signIn(email);
    expect((await team(outsider)).invitations).toEqual([]);
    for (const action of ['resend', 'revoke'] as const) {
      await manage(outsider, id, action).expect(404);
      await manage(seller, id, action).expect(403);
      await post(admin.cookie, '/api/users/invites/' + id + '/' + action, {
        submissionId: randomUUID(),
        email: outsider.email,
      }).expect(400);
    }
    const { body } = await manage(admin, id, 'resend').expect(200);
    const replacement = tokenFrom(body.inviteUrl);
    expect(body).toMatchObject({ id, email });
    expect(replacement).not.toBe(token);
    await accept(cookie, token).expect(410);
    await post(cookie, '/auth/verify-invite', { token: replacement }).expect(
      200,
    );
    await manage(admin, id, 'revoke').expect(200, { success: true });
    await accept(cookie, replacement).expect(410);
    await manage(admin, id, 'resend').expect(404);
    await direct(admin, email).expect(201);
  });

  it('rejects expired and closed Tenant links and releases expired seats', async () => {
    const admin = await registerAdmin();
    await registerSalesman(admin);
    const email = nextEmail();
    const { id, token } = await invite(admin, email);
    const cookie = await signIn(email);
    await db
      .collection('invitations')
      .doc(id)
      .update({ expiresAt: new Date(Date.now() - 1000).toISOString() });
    await accept(cookie, token).expect(410);
    expect(await team(admin)).toMatchObject({
      invitations: [],
      expiredInvitations: [{ id, email }],
      remainingSeats: 1,
    });
    const fresh = await invite(admin, nextEmail());
    await manage(admin, id, 'resend').expect(409);
    await manage(admin, fresh.id, 'revoke').expect(200);
    const { body } = await manage(admin, id, 'resend').expect(200);
    expect(await team(admin)).toMatchObject({
      invitations: [{ id, email }],
      expiredInvitations: [],
      remainingSeats: 0,
    });
    await tenantRef(admin.tenantId).update({ status: 'closing' });
    await accept(cookie, tokenFrom(body.inviteUrl)).expect(410);
  });

  it('bounds expired links and supersedes stale addresses on a new invitation or direct profile', async () => {
    const admin = await registerAdmin();
    const now = Date.now();
    const old = Array.from(
      { length: RECENT_EXPIRED_INVITATIONS + 1 },
      (_, index) => ({
        id: randomUUID(),
        email: nextEmail(),
        expiresAt: new Date(now - (index + 1) * 1000).toISOString(),
      }),
    );
    const batch = db.batch();
    for (const item of old)
      batch.create(db.collection('invitations').doc(item.id), {
        ...item,
        tenantId: admin.tenantId,
        tokenHash: createHash('sha256').update(randomUUID()).digest('hex'),
      });
    await batch.commit();
    const before = await team(admin);
    expect(before.expiredInvitations).toEqual(
      old.slice(0, RECENT_EXPIRED_INVITATIONS),
    );
    expect(before.remainingSeats).toBe(2);
    await invite(admin, old[0].email);
    await direct(admin, old[1].email).expect(201);
    const after = await team(admin);
    expect(after.expiredInvitations).toEqual(old.slice(2));
    expect(after.remainingSeats).toBe(0);
    await manage(admin, old[0].id, 'revoke').expect(404);
    await manage(admin, old[1].id, 'resend').expect(404);
  });

  it('prevents competing Admin signup and invitation acceptance from binding the same identity twice', async () => {
    const admin = await registerAdmin();
    const email = nextEmail();
    const { token } = await invite(admin, email);
    const cookie = await signIn(email);
    const attempts = await Promise.all([
      accept(cookie, token),
      post(cookie, '/auth/register', {
        businessName: 'Competitor',
        username: randomUUID(),
      }),
    ]);
    expect(attempts.map((r) => r.status).sort()).toEqual([201, 409]);
    const result = userSchema.parse(
      attempts.find((r) => r.status === 201)!.body,
    );
    const members = await memberships.where('email', '==', email).get();
    expect(members.docs.map((m) => m.id)).toEqual([result.id]);
    const owned = await db
      .collection('tenants')
      .where('adminId', '==', result.id)
      .get();
    expect(owned.size).toBe(result.role === 'admin' ? 1 : 0);
    expect((await team(admin)).salesmen).toHaveLength(
      result.role === 'salesman' ? 1 : 0,
    );
  });

  it('serializes simultaneous direct and invitation requests for the final seat and checks reactivation', async () => {
    const admin = await registerAdmin();
    const seller = await registerSalesman(admin);
    const attempts = await Promise.all([
      grant(admin, nextEmail()),
      direct(admin, nextEmail()),
    ]);
    expect(attempts.filter((r) => r.status === 409)).toHaveLength(1);
    const current = await team(admin);
    expect(current.salesmen.length + current.invitations.length).toBe(2);
    await grant(admin, nextEmail()).expect(409);
    await direct(admin, nextEmail()).expect(409);
    await changeStatus(admin, seller.id, 'inactive').expect(200);
    const replacement = await invite(admin, nextEmail());
    await changeStatus(admin, seller.id, 'active').expect(409);
    await manage(admin, replacement.id, 'revoke').expect(200);
    await changeStatus(admin, seller.id, 'active').expect(200);
  });

  it('activates a directly created profile only through its reserved verified identity and preserves the member ID', async () => {
    const admin = await registerAdmin();
    const email = nextEmail();
    const { body: pending } = await direct(admin, email.toUpperCase()).expect(
      201,
    );
    expect(pending).toMatchObject({
      email,
      pendingActivation: true,
      role: 'salesman',
    });
    const ref = membershipRef(pending.id);
    const wrong = await signIn(nextEmail());
    await request(app).get('/api/users/me').set('Cookie', wrong).expect(403);
    expect((await ref.get()).data()?.pendingActivation).toBe(true);
    const cookie = await signIn(email);
    await post(cookie, '/auth/register', {
      businessName: 'Other',
      username: randomUUID(),
    }).expect(409);
    const { body } = await request(app)
      .get('/api/users/me')
      .set('Cookie', cookie)
      .expect(200);
    expect(body).toMatchObject({
      id: pending.id,
      email,
      tenantId: admin.tenantId,
      role: 'salesman',
    });
    expect((await ref.get()).data()?.pendingActivation).toBe(false);
    await direct(await registerAdmin(), email).expect(409);
  });
});
