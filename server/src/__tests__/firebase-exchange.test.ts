import { randomUUID } from 'node:crypto';
import { firebaseTokenSchema } from '@sales-app/shared';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  inMemoryPersistence,
  initializeAuth,
  signInWithCustomToken,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  doc,
  getDoc,
  getFirestore,
  setLogLevel,
} from 'firebase/firestore/lite';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { app } from './helpers/http.js';
import { auth } from '../auth.js';
import { config } from '../config.js';
import { db } from '../db/connection.js';
import {
  createProduct,
  registerAdmin,
  registerSalesman,
  signIn,
} from './helpers/fixtures.js';

const exchange = (cookie: string) =>
  request(app).post('/auth/firebase-token').set('Cookie', cookie);

// Expected denied reads include private document paths in SDK warnings.
setLogLevel('silent');

describe('Live Firebase read sessions', () => {
  it('does not acknowledge sign-out if Firestore fails to revoke the session', async () => {
    const admin = await registerAdmin();
    const context = await auth.$context;
    const revoke = vi
      .spyOn(context.internalAdapter, 'deleteSession')
      .mockRejectedValueOnce(new Error('Database unavailable'));
    const diagnostics = vi.spyOn(console, 'error').mockImplementation(() => {});
    const signOut = () =>
      request(app)
        .post('/api/auth/sign-out')
        .set('Origin', config.PUBLIC_APP_ORIGIN)
        .set('Cookie', admin.cookie)
        .send({});
    try {
      const failure = await signOut().expect(500);
      expect(failure.get('Set-Cookie')).toBeUndefined();
      expect(failure.text).not.toContain('Database unavailable');
      expect(diagnostics.mock.calls.flat().map(String).join(' ')).not.toContain(
        'Database unavailable',
      );
    } finally {
      revoke.mockRestore();
      diagnostics.mockRestore();
    }
    await signOut().expect(200);
    await exchange(admin.cookie).expect(401);
  });

  it('requires active membership and derives every claim from the server', async () => {
    await request(app).post('/auth/firebase-token').expect(401);
    const unbound = await signIn(randomUUID() + '@example.org');
    await exchange(unbound).expect(403);
    const admin = await registerAdmin();
    await exchange(admin.cookie)
      .send({ sid: randomUUID(), role: 'admin' })
      .expect(400);
    await exchange(admin.cookie)
      .set('Origin', 'https://other.example.org')
      .expect(403);
    await request(app)
      .post('/api/auth/sign-out')
      .set('Cookie', admin.cookie)
      .set('Origin', 'https://other.example.org')
      .send({})
      .expect(403);
    await exchange(admin.cookie).expect(200);
  });

  it.each([
    'sign-out',
    'remote revocation',
    'expiry',
    'deactivation',
    'closing',
  ] as const)(
    'denies server and SDK access after %s, including after Firebase refresh',
    async (reason) => {
      const admin = await registerAdmin();
      const product = await createProduct(admin);
      const actor =
        reason === 'deactivation' ? await registerSalesman(admin) : admin;
      const grant = await exchange(actor.cookie)
        .expect(200)
        .expect('Cache-Control', 'no-store');
      const { token } = firebaseTokenSchema.parse(grant.body);
      const client = initializeApp(
        { projectId: config.GCLOUD_PROJECT, apiKey: 'demo' },
        randomUUID(),
      );
      try {
        const auth = initializeAuth(client, {
          persistence: inMemoryPersistence,
        });
        connectAuthEmulator(
          auth,
          'http://' + process.env.FIREBASE_AUTH_EMULATOR_HOST,
          { disableWarnings: true },
        );
        const store = getFirestore(client);
        const [host, port] = process.env.FIRESTORE_EMULATOR_HOST!.split(':');
        connectFirestoreEmulator(store, host, Number(port));
        const { user } = await signInWithCustomToken(auth, token);
        expect(user.uid).toBe(actor.id);
        const { claims } = await user.getIdTokenResult();
        expect(claims).toMatchObject({
          sid: actor.sessionId,
          tenantId: actor.tenantId,
          role: actor === admin ? 'admin' : 'salesman',
          tokenVersion: 0,
        });
        expect(claims).not.toHaveProperty('token');
        const ref = doc(
          store,
          'tenants',
          actor.tenantId,
          'activeProducts',
          product.id,
        );
        expect((await getDoc(ref)).data()).toEqual(product);

        const session = db.doc('sessions/' + actor.sessionId);
        switch (reason) {
          case 'remote revocation': {
            const other = await signIn(actor.email);
            await request(app)
              .post('/api/users/me/revoke-other-sessions')
              .set('Cookie', other)
              .send({ submissionId: randomUUID() })
              .expect(200);
            await exchange(other).expect(200);
            expect((await session.get()).exists).toBe(false);
            break;
          }
          case 'sign-out':
            await request(app)
              .post('/api/auth/sign-out')
              .set('Cookie', actor.cookie)
              .set('expo-origin', 'bmstudiosales://')
              .send({})
              .expect(200);
            expect((await session.get()).exists).toBe(false);
            break;
          case 'expiry':
            await session.update({ expiresAt: new Date(Date.now() - 1000) });
            break;
          case 'deactivation':
            await request(app)
              .patch('/api/users/' + actor.id)
              .set('Cookie', admin.cookie)
              .send({ submissionId: randomUUID(), status: 'inactive' })
              .expect(200);
            expect((await session.get()).exists).toBe(false);
            break;
          case 'closing':
            await db
              .doc('tenants/' + actor.tenantId)
              .update({ status: 'closing' });
            break;
        }

        await expect(getDoc(ref)).rejects.toMatchObject({
          code: 'permission-denied',
        });
        await user.getIdToken(true);
        await expect(getDoc(ref)).rejects.toMatchObject({
          code: 'permission-denied',
        });
        await exchange(actor.cookie).expect(401);
        await request(app)
          .post('/api/products')
          .set('Cookie', actor.cookie)
          .send({
            submissionId: randomUUID(),
            name: 'New product',
            sellingPrice: '10.00',
          })
          .expect(401);
      } finally {
        await deleteApp(client);
      }
    },
  );
});
