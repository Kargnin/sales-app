import { randomUUID } from 'node:crypto';
import { shopMapSchema } from '@sales-app/shared';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { db } from '../db/connection.js';
import { membershipRef, sessions, shops } from '../db/schema.js';
import {
  type Actor,
  createShop,
  registerAdmin,
  registerSalesman,
  shopInput,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';

const area = { north: 20, south: 19, west: 72, east: 73 };
const map = (actor: Actor, filters: object = {}) =>
  request(app)
    .post('/api/shops/map')
    .set('Cookie', actor.cookie)
    .send({ ...area, ...filters });

describe('Shop map', () => {
  it('finds a Shop outside the first directory page and limits only matching pins', async () => {
    const admin = await registerAdmin();
    const salesman = await registerSalesman(admin);
    const target = await createShop(admin, 'Zebra');
    const collection = shops(admin.tenantId);
    const original = (await collection.doc(target.id).get()).data()!;
    // Place ten earlier names outside the rectangle and 50 at its edges.
    const batch = db.batch();
    for (let i = 0; i < 60; i++) {
      const id = randomUUID();
      const name = 'Market ' + i;
      const revision = randomUUID();
      batch.create(collection.doc(id), {
        ...original,
        id,
        name,
        nameKey: name.toLowerCase(),
        currentReferenceLocationRevisionId: revision,
        referenceLocation: {
          ...original.referenceLocation,
          id: revision,
          shopId: id,
          latitude: i < 5 ? 21 : i % 2 ? area.south : area.north,
          longitude: i >= 5 && i < 10 ? 71 : i % 2 ? area.east : area.west,
        },
      });
    }
    await batch.commit();
    const first = await request(app)
      .get('/api/shops')
      .set('Cookie', salesman.cookie)
      .expect(200);
    expect(first.body.shops).toHaveLength(10);
    expect(first.body.shops).not.toContainEqual(
      expect.objectContaining({ id: target.id }),
    );
    const { body } = await map(salesman, {
      north: 19.5,
      south: 19.05,
      east: 72.9,
      west: 72.8,
    }).expect(200);
    expect(body).toEqual({
      shops: [
        {
          id: target.id,
          name: 'Zebra',
          addressLine: null,
          approvalStatus: 'approved',
          archivedAt: null,
          referenceLocation: { latitude: 19.076, longitude: 72.8777 },
        },
      ],
      hasMore: false,
    });
    const dense = shopMapSchema.parse((await map(salesman).expect(200)).body);
    expect(dense.shops).toHaveLength(50);
    expect(dense.hasMore).toBe(true);
    const markets = await map(admin, { search: ' mArKeT ' }).expect(200);
    expect(markets.body.shops).toHaveLength(50);
    expect(markets.body.hasMore).toBe(false);
  });

  it('applies Tenant, approval and archive rules even for the registering Salesman', async () => {
    const admin = await registerAdmin();
    const salesman = await registerSalesman(admin);
    const approved = await createShop(admin, 'Corner Store');
    const pending = await createShop(salesman, 'Corner Pending');
    const archived = await createShop(admin, 'Corner Closed');
    await request(app)
      .post('/api/shops/' + archived.id + '/archive')
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), expectedVersion: 1 })
      .expect(200);
    await createShop(await registerAdmin(), 'Corner Foreign');
    const all = { includeArchived: 'true', search: 'corner' };
    const field = await map(salesman, all).expect(200);
    expect(field.body.shops).toMatchObject([{ id: approved.id }]);
    for (const approvalStatus of ['pending_approval', 'rejected'])
      await map(salesman, { approvalStatus }).expect(403);
    const queue = await map(admin, {
      approvalStatus: 'pending_approval',
    }).expect(200);
    expect(queue.body.shops).toMatchObject([{ id: pending.id }]);
    expect((await map(admin).expect(200)).body.shops).toHaveLength(2);
    expect((await map(admin, all).expect(200)).body.shops).toHaveLength(3);
    const openOrClosed = await map(admin, {
      ...all,
      approvalStatus: 'approved',
    }).expect(200);
    expect(openOrClosed.body.shops).toMatchObject([
      { id: archived.id, archivedAt: expect.any(String) },
      { id: approved.id },
    ]);
  });

  it('queries both sides of the date line without including the middle', async () => {
    const admin = await registerAdmin();
    for (const longitude of [-179, 0, 179])
      await request(app)
        .post('/api/shops')
        .set('Cookie', admin.cookie)
        .send({
          submissionId: randomUUID(),
          ...shopInput,
          referenceLocation: { ...shopInput.referenceLocation, longitude },
        })
        .expect(201);
    const result = await map(admin, { west: 178, east: -178 }).expect(200);
    expect(result.body.shops).toMatchObject([
      { referenceLocation: { longitude: -179 } },
      { referenceLocation: { longitude: 179 } },
    ]);
  });

  it('rejects invalid input and rechecks the live session and membership on every request', async () => {
    const admin = await registerAdmin();
    const salesman = await registerSalesman(admin);
    await request(app).post('/api/shops/map').send(area).expect(401);
    await map(admin, { limit: 100 }).expect(400);
    await map(salesman, { north: '20' }).expect(400);
    await map(salesman).expect(200, { shops: [], hasMore: false });
    await membershipRef(salesman.id).update({ status: 'inactive' });
    await map(salesman).expect(401);
    await sessions.doc(admin.sessionId).delete();
    await map(admin).expect(401);
  });
});
