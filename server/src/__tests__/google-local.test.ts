import request from 'supertest';
import { afterAll, expect, it, vi } from 'vitest';
import { app } from './helpers/http.js';
import { nativeCallback } from './helpers/providers.js';
import { testEnvironment } from './helpers/environment.js';

// Only this suite changes the auth profile. Use the normal emulator settings
// and exercise Better Auth's actual authorization URL without contacting Google.
vi.hoisted(() => {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('AUTH_PROFILE', 'google-local');
  vi.stubEnv('PORT', '3001');
  vi.stubEnv('APPLE_CLIENT_ID', '');
  vi.stubEnv('APPLE_CLIENT_SECRET', '');
});
afterAll(() => vi.unstubAllEnvs());

it('starts a Google code exchange with the registered localhost return URL', async () => {
  const start = await request(app)
    .post('/api/auth/sign-in/social')
    .set('expo-origin', 'bmstudiosales://')
    .send({
      provider: 'google',
      callbackURL: nativeCallback,
      errorCallbackURL: nativeCallback,
    })
    .expect(200);
  const target = new URL(start.body.url);
  expect(target.origin + target.pathname).toBe(
    'https://accounts.google.com/o/oauth2/v2/auth',
  );
  expect(target.searchParams.get('redirect_uri')).toBe(
    'http://localhost:3001/api/auth/callback/google',
  );
  expect(target.searchParams.get('client_id')).toBe(
    testEnvironment.GOOGLE_CLIENT_ID,
  );
  expect(target.searchParams.get('code_challenge_method')).toBe('S256');
  expect(target.searchParams.get('scope')?.split(' ').sort()).toEqual([
    'email',
    'openid',
    'profile',
  ]);
});

it('does not register Apple or publish its callback for this profile', async () => {
  await request(app)
    .post('/api/auth/sign-in/social')
    .set('expo-origin', 'bmstudiosales://')
    .send({ provider: 'apple', callbackURL: nativeCallback })
    .expect(404);
  await request(app).get('/api/auth/callback/apple').expect(404);
});
