import { randomUUID } from 'node:crypto';
import { beforeAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import { app } from './helpers/http.js';
import { prepareTrustedVisit } from './helpers/visit-evidence.js';
import {
  type Actor,
  registerAdmin,
  registerSalesman,
  signIn,
  createShop,
  missingEvidence,
  orderBody,
  createProduct,
  createOrder,
  publicTokenFrom,
} from './helpers/fixtures.js';

describe('Dashboard metrics', () => {
  let admin: Actor, salesman: Actor, other: Actor, outsider: Actor;
  const post = (actor: Actor, path: string, input: object = {}) =>
    request(app)
      .post('/api/' + path)
      .set('Cookie', actor.cookie)
      .send({ submissionId: randomUUID(), ...input });

  beforeAll(async () => {
    admin = await registerAdmin();
    salesman = await registerSalesman(admin);
    other = await registerSalesman(admin);
    outsider = await registerAdmin();
    // The registrant earns no credit for either Creator's phone Order.
    const shop = await createShop(other);
    await post(admin, 'shops/' + shop.id + '/approve', {
      expectedVersion: shop.version,
    }).expect(200);
    const archived = await createShop(other);
    await post(admin, 'shops/' + archived.id + '/archive', {
      expectedVersion: archived.version,
    }).expect(200);
    await createShop(other);
    const { body } = await post(salesman, 'visits', {
      shopId: shop.id,
      ...missingEvidence,
    }).expect(201);
    await post(salesman, 'visits/' + body.id + '/complete').expect(200);
    await post(admin, 'visits/' + body.id + '/review', {
      decision: 'accept',
      reason: 'Confirmed with shop',
    }).expect(200);
    await post(other, 'visits', {
      shopId: (await createShop(admin)).id,
      ...missingEvidence,
    }).expect(201);
    const first = await createProduct(admin, 'Soap', '1250.50');
    const second = await createProduct(admin, 'Laundry', '500.00');
    await createOrder(salesman, shop.id, first.id);
    const phone = await createOrder(admin, shop.id, second.id);
    await post(admin, 'orders/' + phone.id + '/payments', {
      amountPaid: '10.00',
      paymentMethod: 'cash',
    }).expect(201);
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

  it('counts non-cancelled Order value independently of collections and only open Shop approvals', async () => {
    const { body } = await metrics(admin);
    expect(body).toEqual({
      totalRevenue: '1750.50',
      activeSalesmen: 2,
      totalVisits: 1,
      pendingApprovals: 1,
    });
  });
  it('rejects unsupported time ranges and attempts to override the signed-in scope', async () => {
    for (const filters of [
      { from: new Date().toISOString() },
      { salesmanId: other.id },
      { tenantId: outsider.tenantId },
    ])
      await request(app)
        .get('/api/dashboard/metrics')
        .set('Cookie', salesman.cookie)
        .query(filters)
        .expect(400);
  });
  it('counts a direct Salesman only after verified activation and until deactivation', async () => {
    const owner = await registerAdmin();
    await post(owner, 'users/generate-invite', {
      email: randomUUID() + '@example.org',
    }).expect(200);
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
  it('counts automatic and late accepted Visits independently of Orders and current account access', async () => {
    const owner = await registerAdmin();
    const seller = await registerSalesman(owner);
    const product = await createProduct(owner);
    const trusted = await prepareTrustedVisit(owner, seller);
    await trusted.upload().expect(200);
    const automatic = (await trusted.start().expect(201)).body;
    expect((await metrics(owner)).body.totalVisits).toBe(0);
    await post(seller, 'orders', {
      ...orderBody(trusted.shop.id, product.id),
      intakeMethod: 'in_person',
      visitId: automatic.id,
    }).expect(201);
    expect((await metrics(owner)).body).toMatchObject({
      totalRevenue: '25.50',
      totalVisits: 1,
    });

    const start = async () => {
      const { body } = await post(seller, 'visits', {
        shopId: trusted.shop.id,
        ...missingEvidence,
      }).expect(201);
      return 'visits/' + body.id;
    };
    const rejected = await start();
    await post(seller, rejected + '/complete').expect(200);
    await post(owner, rejected + '/review', {
      decision: 'reject',
      reason: 'Wrong shop',
    }).expect(200);
    const late = await start();
    await post(owner, late + '/force-close', {
      reason: 'Forgot to finish',
    }).expect(200);
    await post(seller, late + '/complete').expect(200);
    expect((await metrics(seller)).body.totalVisits).toBe(1);
    await post(owner, late + '/review', {
      decision: 'accept',
      reason: 'Confirmed with shop',
    }).expect(200);
    expect((await metrics(seller)).body.totalVisits).toBe(2);

    await request(app)
      .patch('/api/users/' + seller.id)
      .set('Cookie', owner.cookie)
      .send({ submissionId: randomUUID(), status: 'inactive' })
      .expect(200);
    expect((await metrics(owner)).body).toEqual({
      totalRevenue: '25.50',
      activeSalesmen: 0,
      totalVisits: 2,
      pendingApprovals: 0,
    });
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
