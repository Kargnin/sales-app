import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  apiErrorSchema,
  teamSchema,
  verifiedInviteSchema,
} from '@sales-app/shared';
import { app } from './helpers/http.js';
import { publicAppOrigin } from '../config.js';
import {
  type Actor,
  registerAdmin,
  registerSalesman,
  signIn,
} from './helpers/fixtures.js';

describe('API errors', () => {
  it('throttles public Order requests independently of authenticated Orders', async () => {
    const admin = await registerAdmin();
    const lookup = () => request(app).get('/api/orders/public');
    for (let i = 0; i < 60; i++) await lookup().expect(404);
    const { body } = await lookup()
      .expect(429)
      .expect('RateLimit-Remaining', '0')
      .expect('Retry-After', /^\d+$/);
    expect(apiErrorSchema.parse(body).error).toMatch(
      /Too many public order requests/,
    );
    await request(app)
      .get('/api/orders')
      .set('Cookie', admin.cookie)
      .expect(200)
      .expect('RateLimit-Remaining', '199');
  });

  it('keeps field messages without reflecting a phone number', async () => {
    const { body } = await request(app)
      .post('/auth/register')
      .set('Cookie', await signIn(randomUUID() + '@example.com'))
      .send({ username: 'a', businessName: 'Sales', phone: '123456' })
      .expect(400);
    const { fields } = apiErrorSchema.parse(body);
    expect(fields).toMatchObject({
      username: ['Username must be at least 3 characters'],
      phone: ['Phone number must be at least 10 digits'],
    });
    expect(JSON.stringify(body)).not.toContain('123456');
  });

  it('returns the same error contract for malformed JSON', async () => {
    const { body } = await request(app)
      .post('/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"username":')
      .expect(400);
    expect(apiErrorSchema.parse(body)).toEqual({ error: 'Invalid JSON' });
  });
});

describe('Team contracts', () => {
  let admin: Actor;
  let salesman: Actor;
  beforeAll(async () => {
    admin = await registerAdmin();
    salesman = await registerSalesman(admin);
  });

  it('keeps the Admin separate from the page of manageable Salesmen', async () => {
    const { body } = await request(app)
      .get('/api/users?limit=1')
      .set('Cookie', admin.cookie)
      .expect(200);
    const team = teamSchema.parse(body);
    expect(team.admin.id).toBe(admin.id);
    expect(team.salesmen.map(({ id }) => id)).toEqual([salesman.id]);
    expect(team.pagination).toEqual({
      nextCursor: null,
      currentPage: 1,
      totalPages: 1,
      limit: 1,
      totalCount: 1,
    });
    expect(JSON.stringify(body)).not.toMatch(
      /sessionId|tokenVersion|inviteUrl/,
    );
  });

  it('returns a field error for invalid pagination', async () => {
    const { body } = await request(app)
      .get('/api/users?limit=101')
      .set('Cookie', admin.cookie)
      .expect(400);
    expect(apiErrorSchema.parse(body).fields?.limit).toHaveLength(1);
  });

  it.each([{ role: 'admin' }, { role: 'salesman' }, { permissions: ['*'] }])(
    'rejects overposted privileges %j',
    async (fields) => {
      const email = randomUUID() + '@example.com';
      await request(app)
        .post('/api/users')
        .set('Cookie', admin.cookie)
        .send({
          submissionId: randomUUID(),
          ...fields,
          username: randomUUID(),
          email,
        })
        .expect(400);
      await request(app)
        .post('/api/users/generate-invite')
        .set('Cookie', admin.cookie)
        .send({ submissionId: randomUUID(), ...fields, email })
        .expect(400);
    },
  );

  it('assigns invitation roles on the server', async () => {
    const email = randomUUID() + '@example.com';
    const {
      body: { inviteUrl },
    } = await request(app)
      .post('/api/users/generate-invite')
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), email })
      .expect(200);
    const token = new URL(inviteUrl).hash.slice(1);
    const cookie = await signIn(email);
    const { body } = await request(app)
      .post('/auth/verify-invite')
      .set('Cookie', cookie)
      .send({ token })
      .expect(200);
    expect(verifiedInviteSchema.parse(body)).toMatchObject({
      tenantId: admin.tenantId,
      role: 'salesman',
    });
    await request(app)
      .post('/auth/register-salesman')
      .set('Cookie', cookie)
      .send({
        token,
        username: randomUUID(),
        role: 'admin',
      })
      .expect(400);
  });
});

describe('Public Order link configuration', () => {
  it('requires an origin with HTTPS for hosted links', () => {
    expect(publicAppOrigin('https://example.org/', true)).toBe(
      'https://example.org',
    );
    expect(publicAppOrigin('http://localhost:8081', false)).toBe(
      'http://localhost:8081',
    );
    for (const origin of [
      'http://example.org',
      'https://example.org/path',
      'https://secret@example.org',
      'https://example.org/?access=private',
    ]) {
      expect(() => publicAppOrigin(origin, true)).toThrow();
    }
  });
});
