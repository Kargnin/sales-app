import { randomUUID } from 'node:crypto';
import type { ProductTransitionAction } from '@sales-app/shared';
import { describe, beforeAll, it, expect } from 'vitest';
import request from 'supertest';
import {
  registerAdmin,
  registerSalesman,
  createProduct,
  createOrder,
  createShop,
  type Actor,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';
import { identityKey, products, tenantRef } from '../db/schema.js';

describe('Product catalog', () => {
  let admin: Actor, salesman: Actor, outsider: Actor;
  let id: string;
  beforeAll(async () => {
    admin = await registerAdmin();
    salesman = await registerSalesman(admin);
    outsider = await registerAdmin();
    id = (await createProduct(admin)).id;
  });
  const catalog = '/api/products';
  const transition = (
    target: string,
    action: ProductTransitionAction,
    expectedVersion: number,
    submissionId: string = randomUUID(),
  ) =>
    request(app)
      .post(`${catalog}/${target}/${action}`)
      .set('Cookie', admin.cookie)
      .send({ submissionId, expectedVersion });

  it('accepts only name and price and stamps the authenticated actor', async () => {
    const created = await createProduct(admin, '  Laundry Soap  ', '43.5');
    expect(created).toMatchObject({
      tenantId: admin.tenantId,
      name: 'Laundry Soap',
      sellingPrice: '43.50',
      createdByUserId: admin.id,
      updatedByUserId: admin.id,
      version: 1,
      archivedAt: null,
    });
    expect(created).not.toHaveProperty('stockQuantity');
    expect(created).not.toHaveProperty('stockStatus');
  });
  it.each(['admin', 'salesman'])(
    'allows catalog and detail reads by %s',
    async (role) => {
      const { cookie } = role === 'admin' ? admin : salesman;
      const list = await request(app)
        .get(catalog)
        .set('Cookie', cookie)
        .expect(200);
      expect(list.body.products).toContainEqual(
        expect.objectContaining({ id }),
      );
      const info = await request(app)
        .get(catalog + '/' + id)
        .set('Cookie', cookie)
        .expect(200);
      expect(info.body).toEqual(
        list.body.products.find((p: { id: string }) => p.id === id),
      );
      expect(info.body).not.toHaveProperty('nameKey');
      expect(info.body.id).toBe(id);
    },
  );
  it('rejects unsupported filters and invalid page sizes with field information', async () => {
    const { body } = await request(app)
      .get(catalog + '?limit=101&includeArchived=yes&sort=stock')
      .set('Cookie', admin.cookie)
      .expect(400);
    expect(body.fields.limit).toBeDefined();
    expect(body.fields.includeArchived).toBeDefined();
    expect(body.fields.sort).toBeDefined();
  });
  it('sorts the whole prefix match and binds cursors to the sort and archive filter', async () => {
    const a = await createProduct(admin, 'Bar A');
    const b = await createProduct(admin, 'Bar B');
    const c = await createProduct(admin, 'Bar C');
    await transition(b.id, 'archive', 1).expect(200);
    const list = (query: object) =>
      request(app)
        .get(catalog)
        .query({ search: ' BAR ', limit: 1, sort: 'name_desc', ...query })
        .set('Cookie', admin.cookie);
    const { body: first } = await list({}).expect(200);
    expect(first.products).toEqual([c]);
    expect(first.pagination.totalCount).toBe(2);
    const cursor = first.pagination.nextCursor;
    expect((await list({ cursor }).expect(200)).body.products).toEqual([a]);
    await list({ cursor, sort: 'name_asc' }).expect(400);
    await list({ cursor, includeArchived: true }).expect(400);
    const { body: all } = await list({
      includeArchived: true,
      sort: 'name_asc',
    }).expect(200);
    expect(all.products).toEqual([a]);
    expect(all.pagination.totalCount).toBe(3);
  });
  it('does not allow a duplicate active name ignoring case and whitespace', async () => {
    await request(app)
      .post(catalog)
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), name: ' SOAP ', sellingPrice: '1' })
      .expect(409);
    await createProduct(outsider);
  });
  it('acknowledges repeated Product writes once and binds edits to their target', async () => {
    const submissionId = randomUUID();
    const create = (input: object) =>
      request(app).post(catalog).set('Cookie', admin.cookie).send(input);
    const item = { name: 'Extra Soap', sellingPrice: '1.00' };
    await create(item).expect(400);
    const { body: product } = await create({ ...item, submissionId }).expect(
      201,
    );
    await create({
      submissionId,
      name: ' Extra Soap ',
      sellingPrice: '1',
    }).expect(201, product);
    await create({ submissionId, ...item, sellingPrice: '2' }).expect(409);
    const edit = {
      submissionId: randomUUID(),
      expectedVersion: 1,
      sellingPrice: '12',
    };
    const update = (target: string) =>
      request(app)
        .patch(catalog + '/' + target)
        .set('Cookie', admin.cookie)
        .send(edit);
    const { body: updated } = await update(product.id).expect(200);
    await update(product.id).expect(200, updated);
    await create({ ...item, submissionId }).expect(201, updated);
    await update(id).expect(409);
    expect(
      (await products(admin.tenantId).doc(product.id).get()).data()?.version,
    ).toBe(2);
  });
  it('requires authentication', async () => {
    await request(app).get(catalog).expect(401);
    await request(app).post(catalog).send({}).expect(401);
  });
  it('denies Salesman writes', async () => {
    await request(app)
      .post(catalog)
      .set('Cookie', salesman.cookie)
      .send({ submissionId: randomUUID(), name: 'Soap', sellingPrice: '2' })
      .expect(403);
    await request(app)
      .patch(catalog + '/' + id)
      .set('Cookie', salesman.cookie)
      .send({ submissionId: randomUUID(), name: 'Edited', expectedVersion: 1 })
      .expect(403);
  });
  it('isolates reads and updates between Tenants', async () => {
    const list = await request(app)
      .get(catalog)
      .set('Cookie', outsider.cookie)
      .expect(200);
    expect(list.body.products).not.toContainEqual(
      expect.objectContaining({ id }),
    );
    await request(app)
      .get(catalog + '/' + id)
      .set('Cookie', outsider.cookie)
      .expect(404);
    await request(app)
      .patch(catalog + '/' + id)
      .set('Cookie', outsider.cookie)
      .send({ submissionId: randomUUID(), name: 'Changed', expectedVersion: 1 })
      .expect(404);
  });
  it.each([
    { name: '' },
    { name: ' '.repeat(8) },
    { name: 'X'.repeat(121) },
    { sellingPrice: 2 },
    { sellingPrice: '-1' },
    { sellingPrice: '0' },
    { sellingPrice: '1.001' },
    { stockQuantity: 10 },
    { taxRate: '18' },
    { sku: '111' },
    { category: 'soap' },
    { id: 'forged' },
    { tenantId: 'forged' },
    { createdByUserId: 'forged' },
    { archivedAt: new Date() },
  ])('rejects a bad value or forbidden attribute %o', async (fields) => {
    await request(app)
      .post(catalog)
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        name: 'Invalid Product',
        sellingPrice: '2',
        ...fields,
      })
      .expect(400);
  });
  it('allows partial edits, preserving creator and rejecting stale versions', async () => {
    const { id } = await createProduct(admin, 'Spare', '10');
    const path = catalog + '/' + id;
    const result = await request(app)
      .patch(path)
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        name: 'Spare 500 g',
        expectedVersion: 1,
      })
      .expect(200);
    expect(result.body).toMatchObject({
      name: 'Spare 500 g',
      sellingPrice: '10.00',
      version: 2,
      createdByUserId: admin.id,
    });
    const stale = await request(app)
      .patch(path)
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        sellingPrice: '1.00',
        expectedVersion: 1,
      })
      .expect(409);
    expect(stale.body.current.version).toBe(2);
    await request(app)
      .patch(path)
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), expectedVersion: 2 })
      .expect(400);
    await request(app)
      .patch(path)
      .set('Cookie', admin.cookie)
      .send({ submissionId: randomUUID(), name: 'Missing version' })
      .expect(400);
  });
  it('never exposes hard delete even before an order exists', async () => {
    const path = catalog + '/' + id;
    await request(app).delete(path).set('Cookie', admin.cookie).expect(404);
    const shop = await createShop(admin);
    await createOrder(admin, shop.id, id);
    await request(app).delete(path).set('Cookie', admin.cookie).expect(404);
    await request(app).get(path).set('Cookie', admin.cookie).expect(200);
  });
  it.each(['archive', 'restore'])(
    'requires a same-Tenant Admin and strict versioned command to %s',
    async (action) => {
      const path = `${catalog}/${id}/${action}`;
      const input = { submissionId: randomUUID(), expectedVersion: 1 };
      await request(app).post(path).send(input).expect(401);
      await request(app)
        .post(path)
        .set('Cookie', salesman.cookie)
        .send(input)
        .expect(403);
      await request(app)
        .post(path)
        .set('Cookie', outsider.cookie)
        .send(input)
        .expect(404);
      for (const fields of [
        { expectedVersion: undefined },
        { submissionId: undefined },
        { archivedByUserId: admin.id },
      ])
        await request(app)
          .post(path)
          .set('Cookie', admin.cookie)
          .send({ ...input, ...fields })
          .expect(400);
    },
  );
  it('prevents editing archived Products and excludes them from the active catalog', async () => {
    const original = await createProduct(admin, 'Obsolete');
    const { body: archived } = await transition(
      original.id,
      'archive',
      1,
    ).expect(200);
    const path = catalog + '/' + archived.id;
    await request(app)
      .patch(path)
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        expectedVersion: archived.version,
        name: 'Restored',
      })
      .expect(409);
    await request(app)
      .get(path)
      .set('Cookie', admin.cookie)
      .expect(200, archived);
    await request(app).get(path).set('Cookie', salesman.cookie).expect(404);
    await request(app).get(path).set('Cookie', outsider.cookie).expect(404);
    const sales = await request(app)
      .get(catalog + '?includeArchived=true&search=obsolete')
      .set('Cookie', salesman.cookie)
      .expect(200);
    expect(sales.body.products).not.toContainEqual(
      expect.objectContaining({ id: archived.id }),
    );
    const owners = await request(app)
      .get(catalog + '?includeArchived=true&search=obsolete')
      .set('Cookie', admin.cookie)
      .expect(200);
    expect(owners.body.products).toEqual([archived]);
  });
  it('binds lifecycle retries to their intent and appends each valid transition once', async () => {
    const original = await createProduct(admin, 'Round trip', '9999999999.99');
    const target = original.id;
    const archiveId = randomUUID();
    await transition(target, 'restore', 1).expect(409);
    const { body: archived } = await transition(
      target,
      'archive',
      1,
      archiveId,
    ).expect(200);
    expect(archived).toEqual({
      ...original,
      version: 2,
      updatedAt: expect.any(String),
      archivedAt: archived.updatedAt,
      archivedByUserId: admin.id,
    });
    await transition(target, 'archive', 1, archiveId).expect(200, archived);
    await transition(id, 'archive', 1, archiveId).expect(409);
    await transition(target, 'restore', 2, archiveId).expect(409);
    await transition(target, 'archive', 2).expect(409);
    const stale = await transition(target, 'restore', 1).expect(409);
    expect(stale.body.current).toEqual(archived);
    const restoreId = randomUUID();
    const { body: restored } = await transition(
      target,
      'restore',
      2,
      restoreId,
    ).expect(200);
    expect(restored).toEqual({
      ...original,
      version: 3,
      updatedAt: expect.any(String),
    });
    await transition(target, 'restore', 2, restoreId).expect(200, restored);
    await transition(target, 'archive', 1, archiveId).expect(200, restored);
    const events = await tenantRef(admin.tenantId)
      .collection('auditLogs')
      .where('entityId', '==', target)
      .get();
    expect(events.size).toBe(2);
    for (const [eventType, version, createdAt] of [
      ['archived', 2, archived.updatedAt],
      ['restored', 3, restored.updatedAt],
    ])
      expect(events.docs.map((doc) => doc.data())).toContainEqual(
        expect.objectContaining({
          entityType: 'product',
          tenantId: admin.tenantId,
          actorUserId: admin.id,
          eventType,
          version,
          createdAt,
        }),
      );
  });
  it('releases a name on archive and refuses to take it from a new Product on restore', async () => {
    const original = await createProduct(admin, 'Citrus');
    const { body: archived } = await transition(
      original.id,
      'archive',
      1,
    ).expect(200);
    const replacement = await createProduct(admin, '  CITRUS  ');
    const tenant = tenantRef(admin.tenantId);
    const reserved = tenant
      .collection('productNames')
      .doc(identityKey(original.name));
    const active = tenant.collection('activeProducts').doc(original.id);
    const failed = await transition(original.id, 'restore', 2).expect(409);
    expect(failed.body).toEqual({
      error: 'An active product already uses this name',
    });
    expect((await reserved.get()).data()).toEqual({
      productId: replacement.id,
    });
    expect((await active.get()).exists).toBe(false);
    await request(app)
      .get(catalog + '/' + original.id)
      .set('Cookie', admin.cookie)
      .expect(200, archived);
    const rename = (target: string, name: string) =>
      request(app)
        .patch(catalog + '/' + target)
        .set('Cookie', admin.cookie)
        .send({ submissionId: randomUUID(), expectedVersion: 1, name });
    await rename(replacement.id, 'soap').expect(409);
    expect((await reserved.get()).data()).toEqual({
      productId: replacement.id,
    });
    await rename(replacement.id, 'Citrus Plus').expect(200);
    const { body: restored } = await transition(
      original.id,
      'restore',
      2,
    ).expect(200);
    expect((await reserved.get()).data()).toEqual({ productId: original.id });
    expect((await active.get()).data()).toEqual(restored);
  });
});
