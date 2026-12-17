import { randomUUID } from 'node:crypto';
import { beforeAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import { app } from './helpers/http.js';
import {
  type Actor,
  registerAdmin,
  registerSalesman,
  signIn,
  createShop,
  missingEvidence,
  createProduct,
  createOrder,
  publicTokenFrom,
} from './helpers/fixtures.js';

describe('Dashboard metrics', () => {
  let admin: Actor, salesman: Actor, other: Actor, outsider: Actor;

  beforeAll(async () => {
    admin = await registerAdmin();
    salesman = await registerSalesman(admin);
    other = await registerSalesman(admin);
    outsider = await registerAdmin();
    const shop = await createShop(admin);
    await createShop(other);
    const { body } = await request(app)
      .post('/api/visits')
      .set('Cookie', salesman.cookie)
      .send({
        submissionId: randomUUID(),
        shopId: shop.id,
        ...missingEvidence,
      })
      .expect(201);
    await request(app)
      .post('/api/visits/' + body.id + '/complete')
      .set('Cookie', salesman.cookie)
      .send({ submissionId: randomUUID() })
      .expect(200);
    await request(app)
      .post('/api/visits/' + body.id + '/review')
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        decision: 'accept',
        reason: 'Confirmed with shop',
      })
      .expect(200);
    await request(app)
      .post('/api/visits')
      .set('Cookie', other.cookie)
      .send({
        submissionId: randomUUID(),
        shopId: (await createShop(admin)).id,
        ...missingEvidence,
      })
      .expect(201);
    const first = await createProduct(admin, 'Soap', '1250.50');
    const second = await createProduct(admin, 'Laundry', '500.00');
    await createOrder(salesman, shop.id, first.id);
    await createOrder(admin, shop.id, second.id);
    const cancelled = await createOrder(salesman, shop.id, second.id);
    await request(app)
      .post('/api/orders/public/cancel')
      .send({ submissionId: randomUUID(), token: publicTokenFrom(cancelled) })
      .expect(200);
  });

  const metrics = (actor: Actor) =>
    request(app)
      .get('/api/dashboard/metrics')
      .set('Cookie', actor.cookie)
      .expect(200);

  it('counts only active Orders and accepted Visits across the Admin’s Tenant', async () => {
    const { body } = await metrics(admin);
    expect(body).toMatchObject({
      totalRevenue: '1750.50',
      activeSalesmen: 2,
      totalVisits: 1,
      pendingApprovals: 1,
    });
  });
  it('counts a direct Salesman only after verified activation and until deactivation', async () => {
    const owner = await registerAdmin();
    const email = randomUUID() + '@example.org';
    const { body: seller } = await request(app)
      .post('/api/users')
      .set('Cookie', owner.cookie)
      .send({ submissionId: randomUUID(), username: randomUUID(), email })
      .expect(201);
    expect((await metrics(owner)).body.activeSalesmen).toBe(0);

    await request(app)
      .get('/api/users/me')
      .set('Cookie', await signIn(email))
      .expect(200);
    expect((await metrics(owner)).body.activeSalesmen).toBe(1);

    await request(app)
      .patch('/api/users/' + seller.id)
      .set('Cookie', owner.cookie)
      .send({ submissionId: randomUUID(), status: 'inactive' })
      .expect(200);
    expect((await metrics(owner)).body.activeSalesmen).toBe(0);
  });
  it('scopes a Salesman to their own Orders, Visits and Shop submissions', async () => {
    expect((await metrics(salesman)).body).toMatchObject({
      totalRevenue: '1250.50',
      activeSalesmen: 1,
      totalVisits: 1,
      pendingApprovals: 0,
    });
    expect((await metrics(other)).body).toMatchObject({
      totalRevenue: '0.00',
      activeSalesmen: 1,
      totalVisits: 0,
      pendingApprovals: 1,
    });
  });
  it('isolates the metrics of unrelated businesses', async () => {
    expect((await metrics(outsider)).body).toMatchObject({
      totalRevenue: '0.00',
      activeSalesmen: 0,
      totalVisits: 0,
      pendingApprovals: 0,
    });
  });
  it('requires authentication', async () => {
    await request(app).get('/api/dashboard/metrics').expect(401);
  });
});
