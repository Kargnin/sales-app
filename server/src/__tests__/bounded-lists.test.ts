import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '../db/connection.js';
import { products, shops } from '../db/schema.js';
import {
  correctPayment,
  recordPayment,
  recordRefund,
} from '../services/order-finance.service.js';
import {
  type Actor,
  createOrder,
  createProduct,
  createShop,
  missingEvidence,
  orderBody,
  publicTokenFrom,
  registerAdmin,
  registerSalesman,
  session,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';

const read = (actor: Actor, path: string, query: object = {}) =>
  request(app)
    .get('/api/' + path)
    .set('Cookie', actor.cookie)
    .query(query);
const post = (actor: Actor, path: string, input: object) =>
  request(app)
    .post('/api/' + path)
    .set('Cookie', actor.cookie)
    .send(input);
const ids = (rows: { id: string }[]) => rows.map((item) => item.id);

describe('Scoped list boundaries', () => {
  let admin: Actor, salesman: Actor, other: Actor;
  beforeAll(async () => {
    admin = await registerAdmin();
    salesman = await registerSalesman(admin);
    other = await registerSalesman(admin);
  });

  it('keeps ties in ID order and continues after a renamed boundary and earlier insertion', async () => {
    const twins = await Promise.all([
      createShop(admin, 'Corner'),
      createShop(admin, 'CORNER'),
    ]);
    const expected = ids(twins).sort();
    await createShop(salesman, 'Corner unapproved');
    const filters = { search: 'Co', approvalStatus: 'approved', limit: 1 };
    const { body: first } = await read(admin, 'shops', filters).expect(200);
    expect(ids(first.shops)).toEqual(expected.slice(0, 1));
    expect(first.shops[0]).not.toHaveProperty('nameKey');
    expect(first.pagination).toMatchObject({
      currentPage: 1,
      totalCount: 2,
      totalPages: 2,
    });
    const cursor = first.pagination.nextCursor;
    await request(app)
      .patch('/api/shops/' + expected[0])
      .set('Cookie', admin.cookie)
      .send({
        submissionId: randomUUID(),
        expectedVersion: 1,
        name: 'Town Shop',
      })
      .expect(200);
    await createShop(admin, 'Coast');
    const { body: next } = await read(admin, 'shops', {
      ...filters,
      cursor,
    }).expect(200);
    expect(ids(next.shops)).toEqual(expected.slice(1));
    expect(next.pagination).toMatchObject({
      currentPage: 2,
      nextCursor: null,
      totalCount: 2,
    });
    expect(
      ids(
        (await read(admin, 'shops', { search: 'town' }).expect(200)).body.shops,
      ),
    ).toEqual([expected[0]]);

    await read(salesman, 'shops', { ...filters, cursor }).expect(400);
    await read(await registerAdmin(), 'shops', { ...filters, cursor }).expect(
      400,
    );
    await read(admin, 'shops', { ...filters, cursor, limit: 2 }).expect(400);
    await read(admin, 'shops', { ...filters, cursor, search: 'Town' }).expect(
      400,
    );
    await read(admin, 'shops', { ...filters, cursor: 'x'.repeat(90) }).expect(
      400,
    );
    await read(admin, 'shops', { ...filters, cursor, page: 2 }).expect(400);
  });

  it('intersects approval and archive filters with Salesman visibility', async () => {
    const shop = await createShop(salesman, 'Lane Store');
    await createShop(other, 'Lane Store');
    const filter = {
      search: 'lane',
      approvalStatus: 'pending_approval',
      includeArchived: 'true',
    };
    await read(salesman, 'shops', filter).expect(403);
    const list = async (actor: Actor) =>
      (
        await read(
          actor,
          actor === admin ? 'shops' : 'shops/submissions',
          filter,
        ).expect(200)
      ).body.shops;
    expect(ids(await list(salesman))).toEqual([shop.id]);
    await shops(admin.tenantId).doc(shop.id).update({
      archivedAt: new Date().toISOString(),
      archivedByUserId: admin.id,
    });
    expect(await list(salesman)).toEqual([]);
    expect(await list(admin)).toHaveLength(2);
    expect(
      (
        await read(admin, 'shops', {
          ...filter,
          includeArchived: 'false',
        }).expect(200)
      ).body.shops,
    ).toHaveLength(1);
  });

  it('sorts the entire matching Shop list and binds the cursor to its direction', async () => {
    const first = await createShop(admin, 'Grocery A');
    const last = await createShop(admin, 'Grocery Z');
    const filters = { search: 'grocery', approvalStatus: 'approved', limit: 1 };
    const descending = { ...filters, sort: 'name_desc' };
    const page = await read(admin, 'shops', descending).expect(200);
    expect(ids(page.body.shops)).toEqual([last.id]);
    const cursor = page.body.pagination.nextCursor;
    const next = await read(admin, 'shops', { ...descending, cursor }).expect(
      200,
    );
    expect(ids(next.body.shops)).toEqual([first.id]);
    const ascending = { ...filters, sort: 'name_asc' };
    await read(admin, 'shops', { ...ascending, cursor }).expect(400);
    expect(
      ids((await read(admin, 'shops', ascending).expect(200)).body.shops),
    ).toEqual([first.id]);
  });

  it('can reach a deep Product page by cursor while capping direct offsets', async () => {
    const catalog = products(admin.tenantId);
    const original = await createProduct(admin, 'Bar 000');
    const batch = db.batch();
    for (let i = 1; i <= 100; i++) {
      const name = 'Bar ' + String(i).padStart(3, '0');
      const id = randomUUID();
      batch.create(catalog.doc(id), {
        ...original,
        id,
        name,
        nameKey: name.toLowerCase(),
      });
    }
    await batch.commit();
    await createProduct(admin, 'Outside scope');
    const filters = { search: 'bar', limit: 1 };
    await read(admin, 'products', { ...filters, page: 101 }).expect(400);
    const { body: page } = await read(admin, 'products', {
      ...filters,
      page: 100,
    }).expect(200);
    expect(page.products[0].name).toBe('Bar 099');
    const cursor = page.pagination.nextCursor;
    const { body: end } = await read(admin, 'products', {
      ...filters,
      cursor,
    }).expect(200);
    expect(end.products[0].name).toBe('Bar 100');
    expect(end.pagination).toEqual({
      currentPage: 101,
      totalPages: 101,
      totalCount: 101,
      limit: 1,
      nextCursor: null,
    });
    await read(admin, 'shops', { ...filters, cursor }).expect(400);
  });

  it('keeps the Administrator separate from searchable Salesman pages and status counts', async () => {
    const prefix = salesman.email.split('@')[0].toUpperCase();
    const { body } = await read(admin, 'users', {
      search: prefix,
      status: 'active',
    }).expect(200);
    expect(body.admin.id).toBe(admin.id);
    expect(ids(body.salesmen)).toEqual([salesman.id]);
    expect(body.pagination.totalCount).toBe(1);
    const { body: inactive } = await read(admin, 'users', {
      search: prefix,
      status: 'inactive',
    }).expect(200);
    expect(inactive.salesmen).toEqual([]);
    expect(inactive.pagination).toMatchObject({
      totalCount: 0,
      nextCursor: null,
    });
  });

  it('uses half-open UTC ranges with the Visit review, Salesman and Shop filters', async () => {
    const shop = await createShop(admin);
    const { body: visit } = await post(salesman, 'visits', {
      submissionId: randomUUID(),
      shopId: shop.id,
      ...missingEvidence,
    }).expect(201);
    const filters = {
      reviewStatus: 'review_required',
      shopId: shop.id,
      shopName: shop.name,
      salesmanId: salesman.id,
    };
    const { body } = await read(admin, 'visits', {
      ...filters,
      from: visit.startedAt,
    }).expect(200);
    expect(ids(body.visits)).toEqual([visit.id]);
    expect(
      (
        await read(admin, 'visits', {
          ...filters,
          until: visit.startedAt,
        }).expect(200)
      ).body.visits,
    ).toEqual([]);
    expect(
      (
        await read(admin, 'visits', {
          ...filters,
          reviewStatus: 'auto_verified',
        }).expect(200)
      ).body.visits,
    ).toEqual([]);
    await read(other, 'visits', filters).expect(403);
  });

  it('paginates only the recipient’s matching notices, even as earlier entries become read', async () => {
    const owner = await registerAdmin();
    const seller = await registerSalesman(owner);
    await createShop(seller);
    await createShop(seller);
    const { body: page } = await read(owner, 'notifications', {
      isRead: 'false',
      limit: 1,
    }).expect(200);
    const { id, createdAt } = page.notifications[0];
    expect(page.pagination.totalCount).toBe(2);
    await request(app)
      .patch('/api/notifications/' + id + '/read')
      .set('Cookie', owner.cookie)
      .expect(200);
    const { body: next } = await read(owner, 'notifications', {
      isRead: 'false',
      limit: 1,
      cursor: page.pagination.nextCursor,
    }).expect(200);
    expect(next.notifications).toHaveLength(1);
    expect(next.notifications[0].id).not.toBe(id);
    expect(next.pagination).toMatchObject({ nextCursor: null, totalCount: 1 });
    const filtered = { isRead: 'true', from: createdAt };
    expect(
      ids(
        (await read(owner, 'notifications', filtered).expect(200)).body
          .notifications,
      ),
    ).toEqual([id]);
    expect(
      (await read(seller, 'notifications', filtered).expect(200)).body
        .notifications,
    ).toEqual([]);
  });

  it('keeps Order search and status filters current across payment, correction, cancellation and refund', async () => {
    const shop = await createShop(admin, 'Market Street');
    const item = await createProduct(admin, 'Test Bar');
    const order = await createOrder(salesman, shop.id, item.id);
    const second = await createOrder(admin, shop.id, item.id);
    const third = await createOrder(
      admin,
      (await createShop(admin, 'Different')).id,
      item.id,
    );
    const filters = {
      from: order.createdAt,
      status: 'pending_collection',
      search: 'market',
      limit: 1,
    };
    const { body: page } = await read(admin, 'orders', filters).expect(200);
    expect(page.pagination.totalCount).toBe(2);
    expect(page.orders[0]).not.toHaveProperty('statusKeys');
    expect(page.orders[0]).not.toHaveProperty('shopNameKey');
    expect(page.orders[0].id).toBe(second.id);
    const { body: next } = await read(admin, 'orders', {
      ...filters,
      cursor: page.pagination.nextCursor,
    }).expect(200);
    expect(ids(next.orders)).toEqual([order.id]);
    expect(next.pagination.nextCursor).toBeNull();
    await read(admin, 'orders/shop/' + third.shopId, {
      ...filters,
      cursor: page.pagination.nextCursor,
    }).expect(400);
    expect(
      ids(
        (
          await read(salesman, 'orders', {
            ...filters,
            shopId: shop.id,
          }).expect(200)
        ).body.orders,
      ),
    ).toEqual([order.id]);
    expect(
      (
        await read(admin, 'orders', {
          search: 'market',
          until: order.createdAt,
        }).expect(200)
      ).body.orders,
    ).toEqual([]);

    const actor = session(admin, 'admin');
    const byStatus = async (status: string, actor = admin) =>
      ids(
        (await read(actor, 'orders', { status, shopId: shop.id }).expect(200))
          .body.orders,
      );
    expect(await byStatus('unpaid', salesman)).toEqual([order.id]);
    const payment = await recordPayment(actor, order.id, {
      submissionId: randomUUID(),
      paymentMethod: 'cash',
    });
    expect(await byStatus('paid')).toEqual([order.id]);
    expect(await byStatus('paid', salesman)).toEqual([order.id]);
    expect(await byStatus('pending_collection', salesman)).toEqual([]);
    expect(await byStatus('pending_collection')).toEqual([second.id]);
    await correctPayment(actor, order.id, payment.payment.id, {
      expectedVersion: payment.version,
      submissionId: randomUUID(),
      reason: 'Receipt discrepancy',
      effectiveAmount: '10.00',
    });
    expect(await byStatus('partially_paid')).toEqual([order.id]);
    expect(await byStatus('partially_paid', salesman)).toEqual([order.id]);
    expect(await byStatus('pending_collection', salesman)).toEqual([order.id]);
    expect(await byStatus('paid')).toEqual([]);
    expect(await byStatus('pending_collection')).toEqual([second.id, order.id]);
    const cancellation = {
      submissionId: randomUUID(),
      token: publicTokenFrom(order),
    };
    await post(admin, 'orders/public/cancel', cancellation).expect(200);
    // Retry a lost acknowledgement. Neither the retry nor repayment can
    // make the historical partial payment collectible again.
    await post(admin, 'orders/public/cancel', cancellation).expect(200);
    expect(await byStatus('pending_collection')).toEqual([second.id]);
    expect(await byStatus('partially_paid')).toEqual([order.id]);
    const field = await read(salesman, 'orders', filters).expect(200);
    expect(field.body.pagination.totalCount).toBe(0);
    expect(await byStatus('partially_paid', salesman)).toEqual([order.id]);
    expect(await byStatus('due')).toEqual([order.id]);
    await recordRefund(actor, order.id, {
      expectedVersion: 4,
      submissionId: randomUUID(),
      amount: '10.00',
      refundMethod: 'cash',
    });
    expect(await byStatus('refunded')).toEqual([order.id]);
    expect(await byStatus('due')).toEqual([]);
    expect(await byStatus('pending_collection')).toEqual([second.id]);
    expect(await byStatus('partially_paid')).toEqual([order.id]);
  });

  it('keeps exact active revenue once per acknowledged Order, even beyond numeric precision', async () => {
    const owner = await registerAdmin();
    const creator = await registerSalesman(owner);
    const shop = await createShop(owner);
    const product = await createProduct(owner, 'Large pack', '9999999999.99');
    const command = orderBody(shop.id, product.id, 100000);
    const { body: receipt } = await post(creator, 'orders', command).expect(
      201,
    );
    await post(creator, 'orders', command).expect(201);
    const small = await createProduct(owner, 'Small pack', '0.01');
    await createOrder(owner, shop.id, small.id);
    const total = async (actor: Actor) =>
      (await read(actor, 'dashboard/metrics').expect(200)).body.totalRevenue;
    expect(await total(owner)).toBe('999999999999000.01');
    expect(await total(creator)).toBe('999999999999000.00');
    const cancel = {
      submissionId: randomUUID(),
      token: publicTokenFrom(receipt),
    };
    await post(owner, 'orders/public/cancel', cancel).expect(200);
    await post(owner, 'orders/public/cancel', cancel).expect(200);
    expect(await total(owner)).toBe('0.01');
    expect(await total(creator)).toBe('0.00');
  });
});
