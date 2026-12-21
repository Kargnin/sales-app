import { randomUUID } from 'node:crypto';
import { membershipRequiredSchema, userSchema } from '@sales-app/shared';
import { splitSetCookieHeader } from 'better-auth/cookies';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from './helpers/http.js';
import { db } from '../db/connection.js';
import { registerAdmin, registerSalesman, signIn } from './helpers/fixtures.js';
import { testEnvironment } from './helpers/environment.js';
import {
  nativeCallback,
  providerCallback,
  webCallback,
} from './helpers/providers.js';

const address = () => randomUUID() + '@example.org';
const registration = () => ({
  username: randomUUID(),
  businessName: 'Apex Soap',
});
const profile = (cookie: string) =>
  request(app).get('/api/users/me').set('Cookie', cookie);
const signOut = (cookie: string) =>
  request(app)
    .post('/api/auth/sign-out')
    .set('Origin', testEnvironment.PUBLIC_APP_ORIGIN)
    .set('Cookie', cookie)
    .send({})
    .expect(200);

function expectDenied(result: request.Response, error: string) {
  const location = new URL(result.headers.location);
  expect(location.origin + location.pathname).toBe(webCallback);
  expect(location.searchParams.get('error')).toBe(error);
  expect(result.get('Set-Cookie')?.join(' ')).not.toContain('session_token=');
}

describe.each(['google', 'apple'] as const)(
  '%s provider callbacks',
  (provider) => {
    it('registers the verified identity as sole Admin and recovers the same account after sign-out', async () => {
      const email = address();
      const cookie = await signIn(email, provider);
      const initial = await profile(cookie).expect(403);
      expect(initial.body.code).toBe('MEMBERSHIP_REQUIRED');
      const details = { ...registration(), phone: '9999999991' };
      const { body } = await request(app)
        .post('/auth/register')
        .set('Cookie', cookie)
        .send(details)
        .expect(201);
      const user = userSchema.parse(body);
      expect(user).toMatchObject({
        id: initial.body.identityId,
        username: details.username,
        email,
        phone: details.phone,
        role: 'admin',
        tenantName: details.businessName,
      });
      expect((await profile(cookie).expect(200)).body).toEqual(user);
      // Retrying signup cannot create a second business. Hydration recovers
      // the original membership even if the first acknowledgement was lost.
      await request(app)
        .post('/auth/register')
        .set('Cookie', cookie)
        .send(details)
        .expect(409);
      await profile(cookie).expect(200, user);
      await signOut(cookie);
      await profile(cookie).expect(401);
      const restored = await signIn(email, provider);
      expect((await profile(restored).expect(200)).body).toEqual(user);
      const accounts = await db
        .collection('accounts')
        .where('userId', '==', user.id)
        .get();
      expect(accounts.size).toBe(1);
      expect(accounts.docs[0].data()).toMatchObject({
        providerId: provider,
        accessToken: null,
        refreshToken: null,
        idToken: null,
      });
      await request(app)
        .post('/auth/register')
        .set('Cookie', restored)
        .send(registration())
        .expect(409);
    });

    it('returns a usable session to the Expo callback through the authorization proxy', async () => {
      const email = address();
      const result = await providerCallback(email, provider, { native: true });
      const redirect = new URL(result.headers.location);
      expect(redirect.protocol + '//' + redirect.host + redirect.pathname).toBe(
        nativeCallback,
      );
      const cookies = splitSetCookieHeader(
        redirect.searchParams.get('cookie')!,
      );
      const cookie = cookies.map((item) => item.split(';')[0]).join('; ');
      const session = await request(app)
        .get('/api/auth/get-session')
        .set('expo-origin', nativeCallback)
        .set('Cookie', cookie)
        .expect(200);
      expect(session.body.user).toMatchObject({ email, emailVerified: true });
    });

    it.each([
      ['cancellation', { cancel: true }, 'access_denied'],
      ['provider connection failure', { offline: true }, 'invalid_code'],
    ] as const)(
      'allows a retry after %s without issuing a session',
      async (_, failure, error) => {
        const email = address();
        expectDenied(await providerCallback(email, provider, failure), error);
        await profile(await signIn(email, provider)).expect(403);
      },
    );

    it('rejects unverified email before both signup and recovery', async () => {
      const email = address();
      const unverified = () =>
        providerCallback(email, provider, { verified: false });
      expectDenied(await unverified(), 'email_not_verified');
      await signIn(email, provider);
      expectDenied(await unverified(), 'email_not_verified');
    });
  },
);

describe('Identity and session boundaries', () => {
  it('does not reapply an old profile edit or recover a phone number after removal', async () => {
    const admin = await registerAdmin();
    const edit = { submissionId: randomUUID(), phone: '9999999991' };
    const patch = (input: object) =>
      request(app)
        .patch('/api/users/me')
        .set('Cookie', admin.cookie)
        .send(input);
    const { body } = await patch(edit).expect(200);
    expect(body.phone).toBe(edit.phone);
    await patch({ ...edit, phone: null }).expect(409);
    const cleared = await patch({
      submissionId: randomUUID(),
      phone: null,
    }).expect(200);
    await patch(edit).expect(200, cleared.body);
    await profile(admin.cookie).expect(200, cleared.body);
  });

  it('binds onboarding and sign-out to the identity that opened an unregistered tab', async () => {
    const previousCookie = await signIn(address());
    const activeCookie = await signIn(address());
    const oldIdentity = membershipRequiredSchema.parse(
      (await profile(previousCookie).expect(403)).body,
    );
    const activeIdentity = membershipRequiredSchema.parse(
      (await profile(activeCookie).expect(403)).body,
    );
    expect(oldIdentity.identityId).not.toBe(activeIdentity.identityId);
    expect(Object.keys(oldIdentity).sort()).toEqual([
      'code',
      'error',
      'identityId',
    ]);
    const stale = {
      Cookie: activeCookie,
      Origin: testEnvironment.PUBLIC_APP_ORIGIN,
      'X-Expected-User': oldIdentity.identityId,
    };
    await request(app)
      .post('/auth/register')
      .set(stale)
      .send(registration())
      .expect(401);
    await request(app)
      .post('/auth/verify-invite')
      .set(stale)
      .send({ token: 'a'.repeat(43) })
      .expect(401);
    const refusal = await request(app)
      .post('/api/auth/sign-out')
      .set(stale)
      .send({})
      .expect(401);
    expect(refusal.get('Set-Cookie')).toBeUndefined();
    expect((await profile(activeCookie).expect(403)).body).toEqual(
      activeIdentity,
    );
    const current = { ...stale, 'X-Expected-User': activeIdentity.identityId };
    await request(app)
      .post('/auth/firebase-token')
      .set(current)
      .send({})
      .expect(403);
    await request(app).get('/api/users').set(current).expect(403);
    const { body } = await request(app)
      .post('/auth/register')
      .set(current)
      .send(registration())
      .expect(201);
    expect(body.id).toBe(activeIdentity.identityId);
    await profile(previousCookie).expect(403);
  });

  it('allows a web tab to send its expected account with authenticated requests', async () => {
    await request(app)
      .options('/auth/firebase-token')
      .set('Origin', testEnvironment.PUBLIC_APP_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type, x-expected-user')
      .expect('Access-Control-Allow-Origin', testEnvironment.PUBLIC_APP_ORIGIN)
      .expect('Access-Control-Allow-Credentials', 'true')
      .expect('Access-Control-Allow-Headers', /x-expected-user/i)
      .expect(204);
  });

  it('rejects a stale tab without changing or signing out the newly active account', async () => {
    const previous = await registerAdmin();
    const active = await registerAdmin();
    const stale = {
      Cookie: active.cookie,
      Origin: testEnvironment.PUBLIC_APP_ORIGIN,
      'X-Expected-User': previous.id,
    };

    await request(app).get('/api/users/me').set(stale).expect(401);
    await request(app)
      .patch('/api/users/me')
      .set(stale)
      .send({ submissionId: randomUUID(), phone: '9999999991' })
      .expect(401);
    await request(app)
      .post('/auth/firebase-token')
      .set(stale)
      .send({})
      .expect(401);
    const refusal = await request(app)
      .post('/api/auth/sign-out')
      .set(stale)
      .send({})
      .expect(401);
    expect(refusal.get('Set-Cookie')).toBeUndefined();

    const current = { ...stale, 'X-Expected-User': active.id };
    const { body } = await request(app)
      .get('/api/users/me')
      .set(current)
      .expect(200);
    expect(body).toMatchObject({ id: active.id, phone: null });
    await request(app)
      .get('/api/users/me')
      .set('X-Expected-User', active.id)
      .expect(401);
    await request(app)
      .post('/api/auth/sign-out')
      .set(current)
      .send({})
      .expect(200);
    await profile(active.cookie).expect(401);
    await profile(previous.cookie).expect(200);
  });

  it('requires a provider session before creating a Tenant or returning a profile', async () => {
    await request(app).post('/auth/register').send(registration()).expect(401);
    await request(app).get('/api/users/me').expect(401);
  });

  it('does not link another provider or accept a changed email as an Admin recovery path', async () => {
    const admin = await registerAdmin();
    expectDenied(
      await providerCallback(admin.email, 'apple'),
      'account_not_linked',
    );
    expectDenied(
      await providerCallback(address(), 'google', {
        subject: 'google-' + admin.email,
      }),
      'account_mismatch',
    );
    const { body } = await profile(await signIn(admin.email)).expect(200);
    expect(body).toMatchObject({
      id: admin.id,
      tenantId: admin.tenantId,
      role: 'admin',
    });
  });

  it('rejects identity or role fields in an otherwise valid Tenant registration', async () => {
    const cookie = await signIn(address());
    for (const fields of [
      { role: 'admin' },
      { email: address() },
      { tenantId: randomUUID() },
    ]) {
      await request(app)
        .post('/auth/register')
        .set('Cookie', cookie)
        .send({ ...registration(), ...fields })
        .expect(400);
    }
  });

  it('rejects duplicate usernames across different verified accounts', async () => {
    const first = await registerAdmin();
    const { body } = await profile(first.cookie).expect(200);
    const duplicate = await request(app)
      .post('/auth/register')
      .set('Cookie', await signIn(address()))
      .send({ ...registration(), username: body.username })
      .expect(400);
    expect(duplicate.body.error).toBe('Username is already taken');
  });

  it('revokes only the signed-out session and permits repeated sign-out', async () => {
    const admin = await registerAdmin();
    const second = await signIn(admin.email);
    await signOut(admin.cookie);
    await signOut(admin.cookie);
    expect((await db.doc('sessions/' + admin.sessionId).get()).exists).toBe(
      false,
    );
    await profile(admin.cookie).expect(401);
    await profile(second).expect(200);
  });

  it('rejects an untrusted callback before redirecting to a provider', async () => {
    await request(app)
      .post('/api/auth/sign-in/social')
      .set('Origin', testEnvironment.PUBLIC_APP_ORIGIN)
      .send({
        provider: 'google',
        callbackURL: 'https://other.example.org/auth/callback',
      })
      .expect(403);
  });

  it('exposes no local sign-in, reset or refresh route', async () => {
    for (const path of [
      '/auth/login',
      '/auth/refresh',
      '/auth/reset-password',
      '/api/auth/sign-in/email',
      '/api/auth/sign-up/email',
      '/api/auth/request-password-reset',
      '/api/auth/reset-password',
    ]) {
      await request(app)
        .post(path)
        .set('Origin', testEnvironment.PUBLIC_APP_ORIGIN)
        .send({})
        .expect(404);
    }
  });
});

describe('Team isolation', () => {
  it('only activates the directly created Salesman for the intended provider address', async () => {
    const admin = await registerAdmin();
    const email = address();
    const username = randomUUID();
    const created = await request(app)
      .post('/api/users')
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        username,
        email,
        phone: '8888888888',
      })
      .expect(201);
    expect(created.body).toMatchObject({
      username,
      email,
      role: 'salesman',
      tenantId: admin.tenantId,
      pendingActivation: true,
    });
    await profile(await signIn(address())).expect(403);
    const cookie = await signIn(email, 'apple');
    const { body } = await profile(cookie).expect(200);
    expect(body).toMatchObject({
      id: created.body.id,
      username,
      email,
      phone: '8888888888',
      role: 'salesman',
      tenantId: admin.tenantId,
      tenantName: 'Sales',
    });
    await request(app)
      .post('/api/users')
      .set('Cookie', cookie)
      .send({
        submissionId: randomUUID(),
        username: randomUUID(),
        email: address(),
      })
      .expect(403);
  });

  it('keeps another Tenant’s members out of the Team list and status changes', async () => {
    const salesman = await registerSalesman(await registerAdmin());
    const outsider = await registerAdmin();
    const { body } = await request(app)
      .get('/api/users')
      .set('Cookie', outsider.cookie)
      .expect(200);
    expect(body).toMatchObject({
      admin: { id: outsider.id, role: 'admin' },
      salesmen: [],
      pagination: { totalCount: 0 },
    });
    await request(app)
      .patch('/api/users/' + salesman.id)
      .set('Cookie', outsider.cookie)
      .send({ submissionId: randomUUID(), status: 'inactive' })
      .expect(404);
    await profile(salesman.cookie).expect(200);
  });
});
