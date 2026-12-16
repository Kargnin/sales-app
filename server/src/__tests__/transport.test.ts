import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  apiErrorSchema,
  teamSchema,
  verifiedInviteSchema,
} from '@sales-app/shared';
import { app } from '../app.js';
import { publicAppOrigin } from '../config.js';
import {
  type Actor,
  registerAdmin,
  registerSalesman,
} from './helpers/fixtures.js';

describe('API errors', () => {
  it('keeps field messages without reflecting a password', async () => {
    const { body } = await request(app)
      .post('/auth/register')
      .send({ username: 'a', password: 'secret!' })
      .expect(400);
    const { fields } = apiErrorSchema.parse(body);
    expect(fields).toMatchObject({
      username: ['Username must be at least 3 characters'],
      password: ['Password must be at least 8 characters'],
    });
    expect(JSON.stringify(body)).not.toContain('secret!');
  });

  it('returns the same error contract for malformed JSON', async () => {
    const { body } = await request(app)
      .post('/auth/login')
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
      .set('Authorization', admin.token)
      .expect(200);
    const team = teamSchema.parse(body);
    expect(team.admin.id).toBe(admin.id);
    expect(team.salesmen.map(({ id }) => id)).toEqual([salesman.id]);
    expect(team.pagination).toEqual({
      currentPage: 1,
      totalPages: 1,
      limit: 1,
      totalCount: 1,
    });
    expect(JSON.stringify(body)).not.toMatch(/passwordHash|tokenVersion/);
  });

  it('returns a field error for invalid pagination', async () => {
    const { body } = await request(app)
      .get('/api/users?limit=101')
      .set('Authorization', admin.token)
      .expect(400);
    expect(apiErrorSchema.parse(body).fields?.limit).toHaveLength(1);
  });

  it.each([{ role: 'admin' }, { role: 'salesman' }, { permissions: ['*'] }])(
    'rejects overposted privileges %j',
    async (fields) => {
      await request(app)
        .post('/api/users')
        .set('Authorization', admin.token)
        .send({ ...fields, username: randomUUID(), password: 'fixture123' })
        .expect(400);
      await request(app)
        .post('/api/users/generate-invite')
        .set('Authorization', admin.token)
        .send(fields)
        .expect(400);
    },
  );

  it('assigns invitation roles on the server', async () => {
    const {
      body: { inviteToken },
    } = await request(app)
      .post('/api/users/generate-invite')
      .set('Authorization', admin.token)
      .expect(200);
    const { body } = await request(app)
      .post('/auth/verify-invite')
      .send({ token: inviteToken })
      .expect(200);
    expect(verifiedInviteSchema.parse(body)).toMatchObject({
      tenantId: admin.tenantId,
      role: 'salesman',
    });
    await request(app)
      .post('/auth/register-salesman')
      .send({
        token: inviteToken,
        username: randomUUID(),
        password: 'fixture123',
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
