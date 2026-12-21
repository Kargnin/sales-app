import { randomUUID } from 'node:crypto';
import { accountSecuritySchema } from '@sales-app/shared';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { sessions } from '../db/schema.js';
import { updateTenantSettings } from '../services/settings.service.js';
import {
  registerAdmin,
  registerSalesman,
  session,
  signIn,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';

const security = (cookie: string) =>
  request(app).get('/api/users/me/security').set('Cookie', cookie);
const revoke = (cookie: string, input: object) =>
  request(app)
    .post('/api/users/me/revoke-other-sessions')
    .set('Cookie', cookie)
    .send(input);
const settingsPath = '/api/tenant/settings';
const getSettings = (cookie: string) =>
  request(app).get(settingsPath).set('Cookie', cookie);
const update = (cookie: string, input: object) =>
  request(app).patch(settingsPath).set('Cookie', cookie).send(input);

describe('Profile and session settings', () => {
  it.each(['google', 'apple'] as const)(
    'shows the verified %s provider, current profile and only live sessions',
    async (provider) => {
      const email = randomUUID() + '@example.org';
      const first = await signIn(email, provider);
      const { body: user } = await request(app)
        .post('/auth/register')
        .set('Cookie', first)
        .send({ username: randomUUID(), businessName: 'Soap Co' })
        .expect(201);
      const initial = await sessions.where('userId', '==', user.id).get();
      const current = initial.docs[0];
      const second = await signIn(email, provider);
      const phone = '9999999991';
      await request(app)
        .patch('/api/users/me')
        .set('Cookie', second)
        .send({ submissionId: randomUUID(), phone })
        .expect(200);
      const result = await security(first)
        .expect('Cache-Control', 'no-store')
        .expect(200);
      expect(accountSecuritySchema.parse(result.body)).toEqual({
        user: { ...user, phone },
        provider,
        signedInAt: current.get('createdAt').toDate().toISOString(),
        expiresAt: current.get('expiresAt').toDate().toISOString(),
        otherSessionCount: 1,
      });
      await current.ref.update({ expiresAt: new Date(Date.now() - 1000) });
      expect((await security(second).expect(200)).body.otherSessionCount).toBe(
        0,
      );
      await security(first).expect(401);
    },
  );

  it('lets a Salesman change and clear only their own phone number', async () => {
    const admin = await registerAdmin();
    const seller = await registerSalesman(admin);
    const patch = (input: object) =>
      request(app)
        .patch('/api/users/me')
        .set('Cookie', seller.cookie)
        .set('X-Expected-User', seller.id)
        .send({ submissionId: randomUUID(), ...input });
    const phone = '+919876543210';
    await patch({ phone, userId: admin.id }).expect(400);
    await patch({ phone, role: 'admin' }).expect(400);
    await patch({ phone: '123' }).expect(400);
    await patch({ phone }).expect(200);
    const account = accountSecuritySchema.parse(
      (await security(seller.cookie).expect(200)).body,
    );
    expect(account.user).toMatchObject({
      id: seller.id,
      role: 'salesman',
      phone,
    });
    expect(
      (await security(admin.cookie).expect(200)).body.user.phone,
    ).toBeNull();
    await patch({ phone: null }).expect(200);
    expect(
      (await security(seller.cookie).expect(200)).body.user.phone,
    ).toBeNull();
  });

  it('revokes only other sessions belonging to the caller, once per submission', async () => {
    const admin = await registerAdmin();
    const seller = await registerSalesman(admin);
    const other = await signIn(seller.email);
    const third = await signIn(seller.email);
    const input = { submissionId: randomUUID() };
    await revoke(seller.cookie, { ...input, userId: admin.id }).expect(400);
    await revoke(seller.cookie, input)
      .set('X-Expected-User', admin.id)
      .expect(401);
    expect(
      (await security(seller.cookie).expect(200)).body.otherSessionCount,
    ).toBe(2);
    await revoke(seller.cookie, input).expect(200, { success: true });
    await security(other).expect(401);
    await security(third).expect(401);
    await security(admin.cookie).expect(200);
    await revoke(other, input).expect(401);
    expect(
      (await security(seller.cookie).expect(200)).body.otherSessionCount,
    ).toBe(0);
    const later = await signIn(seller.email);
    await revoke(seller.cookie, input).expect(200, { success: true });
    await security(later).expect(200);
  });
});

describe('Tenant settings', () => {
  const defaults = { visitSessionTimeoutMinutes: 30 };
  const minimum = { visitSessionTimeoutMinutes: 5 };

  it('scopes changes to the active Admin and returns current settings on replay', async () => {
    const admin = await registerAdmin();
    const seller = await registerSalesman(admin);
    const outsider = await registerAdmin();
    const change = { submissionId: randomUUID(), ...minimum };
    await request(app).get(settingsPath).expect(401);
    await getSettings(admin.cookie).expect(200, defaults);
    await getSettings(seller.cookie).expect(403);
    await update(seller.cookie, change).expect(403);
    await expect(
      updateTenantSettings(session(seller, 'salesman'), change),
    ).rejects.toMatchObject({ status: 403 });
    await update(admin.cookie, change).expect(200, minimum);
    await getSettings(admin.cookie).expect(200, minimum);
    await getSettings(outsider.cookie).expect(200, defaults);
    await update(admin.cookie, { ...change, ...defaults }).expect(409);
    await update(admin.cookie, {
      submissionId: randomUUID(),
      ...defaults,
    }).expect(200, defaults);
    await update(admin.cookie, change).expect(200, defaults);
    await getSettings(admin.cookie).expect(200, defaults);
  });

  it('rejects out-of-range, fractional and overposted settings', async () => {
    const admin = await registerAdmin();
    const command = { submissionId: randomUUID(), ...minimum };
    for (const extra of [
      { visitSessionTimeoutMinutes: 4 },
      { visitSessionTimeoutMinutes: 31 },
      { visitSessionTimeoutMinutes: 5.5 },
      { visitSessionTimeoutMinutes: '8' },
      { tenantId: randomUUID() },
      { eraseAfter: new Date().toISOString() },
    ])
      await update(admin.cookie, { ...command, ...extra }).expect(400);
    await getSettings(admin.cookie).expect(200, defaults);
  });
});
