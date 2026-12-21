import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from './helpers/http.js';
import { config, umamiSettings } from '../config.js';

const website = randomUUID();
const salt = randomUUID();
const report = { event: 'sign_in', outcome: 'success' };
const event = { salt, platform: 'web', report };
const crash = {
  event: 'app_error',
  component: 'app',
  category: 'render',
  kind: 'RenderError',
  release: '1.0.0',
};
const secret = 'private@example.org';
const privateData = {
  email: secret,
  url: 'https://app.example.org/orders#token',
  ip: '192.168.0.1',
  order: { amount: '129.00' },
  gps: [12.233, 75.233],
  id: randomUUID(),
  message: secret,
  stack: secret,
};
const receipt = {
  cache: secret,
  sessionId: randomUUID(),
  visitId: randomUUID(),
};
const send = vi.fn<typeof fetch>();
const post = () => request(app).post('/api/telemetry');
const original = config.UMAMI_WEBSITE_ID;

describe('Umami relay', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', send.mockReset());
    Object.assign(config, { UMAMI_WEBSITE_ID: website });
  });
  afterEach(() => {
    Object.assign(config, { UMAMI_WEBSITE_ID: original });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('requires opt-in on a non-demo production server', async () => {
    const live = {
      NODE_ENV: 'production',
      GCLOUD_PROJECT: 'sales-app',
      UMAMI_WEBSITE_ID: website,
    };
    expect(umamiSettings(live)).toBe(website);
    expect(original).toBeUndefined();
    for (const override of [
      { NODE_ENV: 'development' },
      { GCLOUD_PROJECT: 'demo-sales-app' },
      { FIRESTORE_EMULATOR_HOST: '127.0.0.1:18180' },
      { UMAMI_WEBSITE_ID: undefined },
      { UMAMI_WEBSITE_ID: secret },
    ])
      expect(umamiSettings({ ...live, ...override })).toBeUndefined();
    Object.assign(config, { UMAMI_WEBSITE_ID: original });
    await post().send(event).expect(503);
    expect(send).not.toHaveBeenCalled();
  });

  it('sends only allowlisted outcomes and no request metadata, even for sign-in', async () => {
    const log = vi.spyOn(console, 'log');
    const error = vi.spyOn(console, 'error');
    send.mockResolvedValueOnce(Response.json(receipt));
    const response = await post()
      .set('Origin', config.PUBLIC_APP_ORIGIN)
      .set('Referer', privateData.url)
      .set('User-Agent', secret)
      .set('Cookie', 'session=' + secret)
      .set('Authorization', 'Bearer ' + secret)
      .set('X-Forwarded-For', privateData.ip)
      .set('X-Request-Id', secret)
      .send({ ...event, ...privateData, report: { ...report, ...privateData } })
      .expect(204);
    expect(response.text).toBe('');
    expect(response.headers['x-request-id']).toBeUndefined();
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
    const [endpoint, options] = send.mock.calls[0];
    expect(endpoint).toBe('https://gateway.umami.is/api/send');
    expect(options).toEqual({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Sales App)',
      },
      redirect: 'error',
      signal: expect.any(AbortSignal),
      body: expect.any(String),
    });
    expect(JSON.parse(String(options!.body))).toEqual({
      type: 'event',
      payload: {
        website,
        hostname: new URL(config.PUBLIC_APP_ORIGIN).hostname,
        url: '/',
        salt: createHash('sha256').update(salt).digest('hex'),
        name: 'sign_in',
        data: { outcome: 'success', platform: 'web' },
      },
    });
  });

  it('builds a separate error envelope with server time, fresh ID and numeric frames', async () => {
    send.mockResolvedValueOnce(Response.json({ ok: true, cache: secret }));
    const before = Date.now();
    await post()
      .send({
        ...event,
        report: {
          ...crash,
          ...privateData,
          eventId: privateData.id,
          timestamp: 1,
          frames: [{ line: 12, column: 3456, filename: privateData.url }],
        },
      })
      .expect(204);
    const body = JSON.parse(String(send.mock.calls[0][1]!.body));
    expect(body).toEqual({
      type: 'error',
      payload: {
        version: 1,
        website,
        eventId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        timestamp: expect.any(Number),
        url: '/',
        salt: createHash('sha256').update(salt).digest('hex'),
        name: 'RenderError',
        message: 'app_error',
        handled: true,
        release: '1.0.0',
        tags: { platform: 'web', component: 'app', category: 'render' },
        stack: 'at /web.bundle:12:3456',
      },
    });
    expect(body.payload.eventId).not.toBe(privateData.id);
    expect(body.payload.timestamp).toBeGreaterThanOrEqual(before);
    expect(body.payload.timestamp).toBeLessThanOrEqual(Date.now());
  });

  it('reports a native crash without a stack or user profile', async () => {
    send.mockResolvedValueOnce(Response.json({ ok: true }));
    await post()
      .send({
        salt,
        platform: 'android',
        report: {
          ...crash,
          category: 'unexpected',
          kind: 'AndroidNativeCrash',
          frames: [{ line: 1, column: 123 }],
          ...privateData,
        },
      })
      .expect(204);
    const body = JSON.parse(String(send.mock.calls[0][1]!.body));
    expect(body.payload).toMatchObject({
      name: 'AndroidNativeCrash',
      handled: false,
    });
    expect(body.payload).not.toHaveProperty('stack');
    expect(body.payload).not.toHaveProperty('id');
  });

  it('rejects untrusted origins, oversized bodies and unsafe values before transport', async () => {
    await post()
      .set('Origin', 'https://other.example.org')
      .send(event)
      .expect(403);
    await post()
      .send({ ...event, stack: secret.repeat(200) })
      .expect(413);
    for (const input of [
      { ...event, salt: secret },
      { ...event, report: { ...report, outcome: secret } },
      { ...event, report: { ...crash, frames: [{ line: secret, column: 0 }] } },
    ])
      await post().send(input).expect(400, '');
    expect(send).not.toHaveBeenCalled();
  });

  it('discards failed deliveries and provider data, including HTTP 200 bot rejections', async () => {
    const log = vi.spyOn(console, 'error');
    send
      .mockResolvedValueOnce(Response.json({ beep: 'boop' }))
      .mockResolvedValueOnce(Response.json({ ok: false, reason: 'bot' }))
      .mockResolvedValueOnce(Response.json({ error: secret }, { status: 429 }))
      .mockRejectedValueOnce(new Error(secret));
    await post().send(event).expect(503, '');
    await post()
      .send({ ...event, report: crash })
      .expect(503, '');
    await post().send(event).expect(503, '');
    await post().send(event).expect(503, '');
    expect(log).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(4);
    await request(app).get('/api/health').expect(200);
  });

  it('bounds reports independently of business endpoints', async () => {
    const response = await post().send({}).expect(400);
    const remaining = Number(response.headers['ratelimit-remaining']);
    for (let i = 0; i < remaining; i++) await post().send({}).expect(400);
    await post().send(event).expect(429);
    await request(app)
      .get('/api/orders/public')
      .expect(404)
      .expect('RateLimit-Remaining', '59');
    expect(send).not.toHaveBeenCalled();
  });
});
