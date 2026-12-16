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
import { app } from '../app.js';
import { products } from '../db/schema.js';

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
      const { token } = role === 'admin' ? admin : salesman;
      const list = await request(app)
        .get(catalog)
        .set('Authorization', token)
        .expect(200);
      expect(list.body.products).toContainEqual(
        expect.objectContaining({ id }),
      );
      const info = await request(app)
        .get(catalog + '/' + id)
        .set('Authorization', token)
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
      .get(catalog + '?limit=101&includeArchived=yes')
      .set('Authorization', admin.token)
      .expect(400);
    expect(body.fields.limit).toBeDefined();
    expect(body.fields.includeArchived).toBeDefined();
  });
  it('filters and pages by product name', async () => {
    const result = await request(app)
      .get(catalog + '?search=soap&page=1&limit=1')
      .set('Authorization', admin.token)
      .expect(200);
    expect(result.body.products).toHaveLength(1);
    expect(result.body.pagination.totalCount).toBeGreaterThanOrEqual(1);
  });
  it('does not allow a duplicate active name ignoring case and whitespace', async () => {
    await request(app)
      .post(catalog)
      .set('Authorization', admin.token)
      .send({ name: ' SOAP ', sellingPrice: '1' })
      .expect(409);
    await createProduct(outsider);
  });
  it('requires authentication', async () => {
    await request(app).get(catalog).expect(401);
    await request(app).post(catalog).send({}).expect(401);
  });
  it('denies Salesman writes', async () => {
    await request(app)
      .post(catalog)
      .set('Authorization', salesman.token)
      .send({ name: 'Soap', sellingPrice: '2' })
      .expect(403);
    await request(app)
      .patch(catalog + '/' + id)
      .set('Authorization', salesman.token)
      .send({ name: 'Edited', expectedVersion: 1 })
      .expect(403);
  });
  it('isolates reads and updates between Tenants', async () => {
    const list = await request(app)
      .get(catalog)
      .set('Authorization', outsider.token)
      .expect(200);
    expect(list.body.products).not.toContainEqual(
      expect.objectContaining({ id }),
    );
    await request(app)
      .get(catalog + '/' + id)
      .set('Authorization', outsider.token)
      .expect(404);
    await request(app)
      .patch(catalog + '/' + id)
      .set('Authorization', outsider.token)
      .send({ name: 'Changed', expectedVersion: 1 })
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
    { sku: '111' },
    { category: 'soap' },
    { id: 'forged' },
    { tenantId: 'forged' },
    { createdByUserId: 'forged' },
    { archivedAt: new Date() },
  ])('rejects a bad value or forbidden attribute %o', async (fields) => {
    await request(app)
      .post(catalog)
      .set('Authorization', admin.token)
      .send({ name: 'Invalid Product', sellingPrice: '2', ...fields })
      .expect(400);
  });
  it('allows partial edits, preserving creator and rejecting stale versions', async () => {
    const { id } = await createProduct(admin, 'Spare', '10');
    const path = catalog + '/' + id;
    const result = await request(app)
      .patch(path)
      .set('Authorization', admin.token)
      .send({ name: 'Spare 500 g', expectedVersion: 1 })
      .expect(200);
    expect(result.body).toMatchObject({
      name: 'Spare 500 g',
      sellingPrice: '10.00',
      version: 2,
      createdByUserId: admin.id,
    });
    const stale = await request(app)
      .patch(path)
      .set('Authorization', admin.token)
      .send({ sellingPrice: '1.00', expectedVersion: 1 })
      .expect(409);
    expect(stale.body.current.version).toBe(2);
    await request(app)
      .patch(path)
      .set('Authorization', admin.token)
      .send({ expectedVersion: 2 })
      .expect(400);
    await request(app)
      .patch(path)
      .set('Authorization', admin.token)
      .send({ name: 'Missing version' })
      .expect(400);
  });
  it('never exposes hard delete even before an order exists', async () => {
    const path = catalog + '/' + id;
    await request(app)
      .delete(path)
      .set('Authorization', admin.token)
      .expect(404);
    const shop = await createShop(admin);
    await createOrder(admin, shop.id, id);
    await request(app)
      .delete(path)
      .set('Authorization', admin.token)
      .expect(404);
    await request(app).get(path).set('Authorization', admin.token).expect(200);
  });
  it('prevents editing archived Products and excludes them from the active catalog', async () => {
    const archived = await createProduct(admin, 'Obsolete');
    await products(admin.tenantId).doc(archived.id).update({
      archivedAt: new Date().toISOString(),
      archivedByUserId: admin.id,
    });
    const path = catalog + '/' + archived.id;
    await request(app)
      .patch(path)
      .set('Authorization', admin.token)
      .send({ expectedVersion: 1, name: 'Restored' })
      .expect(409);
    await request(app)
      .get(path)
      .set('Authorization', salesman.token)
      .expect(404);
    const sales = await request(app)
      .get(catalog + '?includeArchived=true')
      .set('Authorization', salesman.token)
      .expect(200);
    expect(sales.body.products).not.toContainEqual(
      expect.objectContaining({ id: archived.id }),
    );
    const owners = await request(app)
      .get(catalog + '?includeArchived=true')
      .set('Authorization', admin.token)
      .expect(200);
    expect(owners.body.products).toContainEqual(
      expect.objectContaining({ id: archived.id }),
    );
  });
});
