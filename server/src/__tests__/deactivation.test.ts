import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from './helpers/http.js';
import { registerAdmin, registerSalesman, signIn } from './helpers/fixtures.js';

describe('Membership deactivation', () => {
  it('protects the sole Admin against self-deactivation', async () => {
    const admin = await registerAdmin();
    await request(app)
      .patch('/api/users/' + admin.id)
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), status: 'inactive' })
      .expect(400);
    const { body } = await request(app)
      .get('/api/users/me')
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(body).toMatchObject({
      id: admin.id,
      role: 'admin',
      status: 'active',
    });
  });

  it('revokes every existing session and requires fresh sign-in after reactivation', async () => {
    const admin = await registerAdmin();
    const salesman = await registerSalesman(admin);
    const second = await signIn(salesman.email);
    const change = (status: string) =>
      request(app)
        .patch('/api/users/' + salesman.id)
        .set('Cookie', admin.cookie)
        .send({ submissionId: randomUUID(), status })
        .expect(200);
    const profile = (cookie: string) =>
      request(app).get('/api/users/me').set('Cookie', cookie);
    await profile(second).expect(200);
    expect((await change('inactive')).body.status).toBe('inactive');
    await profile(salesman.cookie).expect(401);
    await profile(second).expect(401);
    const inactive = await signIn(salesman.email);
    await profile(inactive).expect(401);
    expect((await change('active')).body.status).toBe('active');
    for (const cookie of [salesman.cookie, second, inactive]) {
      await profile(cookie).expect(401);
    }
    const restored = await profile(await signIn(salesman.email)).expect(200);
    expect(restored.body).toMatchObject({
      id: salesman.id,
      tenantId: admin.tenantId,
      role: 'salesman',
    });
  });
});
