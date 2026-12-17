import { randomUUID } from 'node:crypto';
import { describe, beforeAll, it, expect } from 'vitest';
import request from 'supertest';
import {
  registerAdmin,
  registerSalesman,
  createProduct,
  createShop,
  createOrder,
  shopInput,
  type Actor,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';
import { tenantRef } from '../db/schema.js';

describe('Shop detail and edits', () => {
  let admin: Actor, salesman: Actor, outsider: Actor;
  let id: string;
  const path = (shopId: string) => '/api/shops/' + shopId;
  beforeAll(async () => {
    admin = await registerAdmin();
    salesman = await registerSalesman(admin);
    outsider = await registerAdmin();
    id = (await createShop(admin)).id;
  });

  it('shows current revision to authorized readers', async () => {
    const { body } = await request(app)
      .get(path(id))
      .set('Cookie', salesman.cookie)
      .expect(200);
    expect(body).toMatchObject({
      ...shopInput,
      registeredByUserId: admin.id,
      approvalStatus: 'approved',
      version: 1,
    });
    expect(body.referenceLocation).toMatchObject({
      id: body.currentReferenceLocationRevisionId,
      confirmationStatus: 'pending',
      trustStatus: 'untrusted',
      revisionNumber: 1,
      proposedByUserId: admin.id,
    });
  });
  it('returns 404 for an unknown Shop', async () => {
    await request(app)
      .get(path(randomUUID()))
      .set('Cookie', admin.cookie)
      .expect(404);
  });
  it('does not let other Tenants read, approve or edit the Shop', async () => {
    await request(app).get(path(id)).set('Cookie', outsider.cookie).expect(404);
    await request(app)
      .post(path(id) + '/approve')
      .set('Cookie', outsider.cookie)
      .send({ submissionId: randomUUID(), expectedVersion: 1 })
      .expect(404);
    await request(app)
      .patch(path(id))
      .set('Cookie', outsider.cookie)
      .send({ submissionId: randomUUID(), expectedVersion: 1, name: 'Stolen' })
      .expect(404);
  });
  it('does not allow Salesmen to edit an approved Shop', async () => {
    await request(app)
      .patch(path(id))
      .set('Cookie', salesman.cookie)
      .send({ submissionId: randomUUID(), expectedVersion: 1, name: 'Edited' })
      .expect(403);
  });
  it.each([
    { ownerName: 'Owner' },
    { name: 'Edited', status: 'approved' },
    { approvalStatus: 'approved' },
    { registeredByUserId: randomUUID() },
    { archivedAt: new Date() },
    { referenceLocation: { source: 'manual', latitude: 19 } },
    { addressLine: 'A\nB' },
    {},
  ])('blocks generic edits to %o', async (fields) => {
    await request(app)
      .patch(path(id))
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), expectedVersion: 1, ...fields })
      .expect(400);
  });
  it('appends a complete location replacement and retains history', async () => {
    const shop = await createShop(admin);
    const revision = {
      source: 'device_current',
      latitude: 18,
      longitude: 72,
      requestedAccuracy: 'highest',
      reportedHorizontalAccuracyM: 20,
      permissionPrecision: 'precise',
      mockedSignal: 'not_mocked',
      fixTime: new Date().toISOString(),
    };
    const { body: updated } = await request(app)
      .patch(path(shop.id))
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        expectedVersion: 1,
        name: ' New Name ',
        addressLine: ' Test Road ',
        referenceLocation: revision,
      })
      .expect(200);
    expect(updated).toMatchObject({
      name: 'New Name',
      addressLine: 'Test Road',
      version: 2,
      registeredByUserId: admin.id,
    });
    expect(updated.referenceLocation).toMatchObject({
      ...revision,
      revisionNumber: 2,
      trustStatus: 'untrusted',
      confirmationStatus: 'pending',
    });
    const stale = await request(app)
      .patch(path(shop.id))
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        expectedVersion: 1,
        primaryPhone: '+918000000000',
      })
      .expect(409);
    expect(stale.body.current.referenceLocation.id).toBe(
      updated.referenceLocation.id,
    );
    const history = (
      await tenantRef(admin.tenantId)
        .collection('shopReferenceLocationRevisions')
        .where('shopId', '==', shop.id)
        .get()
    ).docs
      .map((doc) => doc.data())
      .sort((a, b) => a.revisionNumber - b.revisionNumber);
    expect(history).toHaveLength(2);
    expect(history[0].id).toBe(shop.referenceLocation.id);
    const { body } = await request(app)
      .patch(path(shop.id))
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        expectedVersion: 2,
        addressLine: null,
      })
      .expect(200);
    expect(body.addressLine).toBeNull();
    expect(body.referenceLocation.id).toBe(updated.referenceLocation.id);
  });
  it('requires a reason for rejection and keeps the original Shop rejected after correction', async () => {
    const shop = await createShop(salesman);
    const endpoint = path(shop.id) + '/reject';
    await request(app)
      .post(endpoint)
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), expectedVersion: 1, reason: ' ' })
      .expect(400);
    await request(app)
      .post(endpoint)
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        expectedVersion: 1,
        reason: 'Wrong phone',
      })
      .expect(200);
    const { body } = await request(app)
      .patch(path(shop.id))
      .set('Cookie', salesman.cookie)
      .send({
        submissionId: randomUUID(),
        expectedVersion: 2,
        primaryPhone: '+918123456789',
      })
      .expect(200);
    expect(body).toMatchObject({
      id: shop.id,
      version: 3,
      approvalStatus: 'rejected',
      registeredByUserId: salesman.id,
    });
    const events = (
      await tenantRef(admin.tenantId)
        .collection('auditLogs')
        .where('entityId', '==', shop.id)
        .get()
    ).docs.map((doc) => doc.data());
    expect(events).toContainEqual(
      expect.objectContaining({
        actorUserId: admin.id,
        eventType: 'rejected',
        reason: 'Wrong phone',
      }),
    );
  });
  it('rejects edits while archived', async () => {
    const shop = await createShop(admin);
    await request(app)
      .post(path(shop.id) + '/archive')
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), expectedVersion: 1 })
      .expect(200);
    await request(app)
      .patch(path(shop.id))
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), name: 'Changed', expectedVersion: 2 })
      .expect(409);
  });
  it('removes hard delete for every role even before submission', async () => {
    for (const actor of [admin, salesman, outsider]) {
      await request(app)
        .delete(path(id))
        .set('Cookie', actor.cookie)
        .expect(404);
    }
    const product = await createProduct(admin);
    await createOrder(admin, id, product.id);
    await request(app).delete(path(id)).set('Cookie', admin.cookie).expect(404);
    await request(app).get(path(id)).set('Cookie', admin.cookie).expect(200);
  });
});
