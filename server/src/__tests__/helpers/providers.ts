import { randomUUID } from 'node:crypto';
import { signJWT } from 'better-auth/crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect, vi } from 'vitest';
import { app } from './http.js';
import { testEnvironment } from './environment.js';

type Provider = 'google' | 'apple';
const providers = {
  google: {
    origin: 'https://accounts.google.com',
    token: 'https://oauth2.googleapis.com/token',
    clientId: testEnvironment.GOOGLE_CLIENT_ID,
  },
  apple: {
    origin: 'https://appleid.apple.com',
    token: 'https://appleid.apple.com/auth/token',
    clientId: testEnvironment.APPLE_CLIENT_ID,
  },
};
const codes = new Map<
  string,
  {
    provider: Provider;
    email: string;
    subject: string;
    verified: boolean;
    offline: boolean;
  }
>();
const web = testEnvironment.PUBLIC_APP_ORIGIN;
export const webCallback = web + '/auth/callback';
export const nativeCallback = 'bmstudiosales://auth/callback';

// Only the provider's HTTPS code exchange is synthetic. Better Auth handles
// state, account lookup, session creation, cookies and revocation end to end.
beforeAll(() => {
  const localFetch = globalThis.fetch;
  const intercept: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost')
      return localFetch(input, init);
    const form = new URLSearchParams(await new Request(input, init).text());
    const code = form.get('code')!;
    const identity = codes.get(code);
    if (!identity || providers[identity.provider].token !== url.href)
      throw new Error('Unexpected external request in provider fixture');
    codes.delete(code);
    if (identity.offline) throw new TypeError('Provider unavailable');
    const { provider, email, verified } = identity;
    const { origin, clientId } = providers[provider];
    const idToken = await signJWT(
      {
        iss: origin,
        aud: clientId,
        sub: identity.subject,
        name: 'Test User',
        email,
        email_verified: provider === 'apple' ? String(verified) : verified,
      },
      randomUUID(),
    );
    return Response.json({
      access_token: randomUUID(),
      token_type: 'Bearer',
      expires_in: 3600,
      id_token: idToken,
    });
  };
  vi.stubGlobal('fetch', intercept);
});
afterAll(() => vi.unstubAllGlobals());

function cookieHeader(response: request.Response) {
  return response
    .get('Set-Cookie')!
    .map((header) => header.split(';')[0])
    .join('; ');
}

export function authorizeProvider(
  url: URL,
  provider: Provider,
  email: string,
  {
    verified = true,
    cancel = false,
    offline = false,
    subject = provider + '-' + email.toLowerCase(),
  } = {},
) {
  const path = '/api/auth/callback/' + provider;
  expect(url.origin).toBe(providers[provider].origin);
  expect(url.searchParams.get('client_id')).toBe(providers[provider].clientId);
  expect(url.searchParams.get('redirect_uri')).toBe(
    testEnvironment.BETTER_AUTH_URL + path,
  );
  const state = url.searchParams.get('state')!;
  expect(state).toBeTruthy();

  if (provider === 'apple')
    expect(url.searchParams.get('response_mode')).toBe('form_post');
  const code = randomUUID();
  if (!cancel) codes.set(code, { provider, email, subject, verified, offline });
  const fields: Record<string, string> = cancel
    ? { state, error: 'access_denied' }
    : { state, code };
  return { path, fields };
}

export async function providerCallback(
  email: string,
  provider: Provider,
  {
    native = false,
    ...options
  }: {
    verified?: boolean;
    cancel?: boolean;
    offline?: boolean;
    native?: boolean;
    subject?: string;
  } = {},
) {
  const callbackURL = native ? nativeCallback : webCallback;
  const start = await request(app)
    .post('/api/auth/sign-in/social')
    .set(native ? 'expo-origin' : 'Origin', native ? nativeCallback : web)
    .send({
      provider,
      callbackURL,
      errorCallbackURL: callbackURL,
      disableRedirect: true,
    })
    .expect(200);
  const url = new URL(start.body.url);
  const { path, fields } = authorizeProvider(url, provider, email, options);
  const browser = native
    ? await request(app)
        .get('/api/auth/expo-authorization-proxy')
        .query({ authorizationURL: url.href })
        .expect(302)
        .expect('Location', url.href)
    : start;
  let callback = path + '?' + new URLSearchParams(fields).toString();
  if (provider === 'apple') {
    const post = await request(app)
      .post(path)
      .set('Origin', providers.apple.origin)
      .type('form')
      .send(fields)
      .expect(302);
    const redirect = new URL(post.headers.location);
    expect(redirect.origin + redirect.pathname).toBe(
      testEnvironment.BETTER_AUTH_URL + path,
    );
    callback = redirect.pathname + redirect.search;
  }
  return request(app)
    .get(callback)
    .set('Cookie', cookieHeader(browser))
    .expect(302);
}

export async function signIn(email: string, provider: Provider = 'google') {
  const response = await providerCallback(email, provider);
  expect(response.headers.location).toBe(webCallback);
  const cookies = cookieHeader(response);
  expect(cookies).toContain('session_token=');
  return cookies;
}
