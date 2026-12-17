import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { OrderReceipt } from '@sales-app/shared';
import { config } from '../config.js';
import { db } from '../db/connection.js';
import { tenantRef } from '../db/schema.js';
import { eraseTenant } from '../services/tenant-erasure.service.js';
import { signingPdf } from '../services/order-signing-pdf.js';
import { app } from './helpers/http.js';
import {
  createOrder,
  createProduct,
  createShop,
  publicTokenFrom,
  registerAdmin,
  registerSalesman,
  type Actor,
} from './helpers/fixtures.js';

const key = 'synthetic-signing-key';
const recipientEmail = 'shop-owner@example.org';
const token = 'test-signing-token';
const origin = 'https://app.documenso.com';
const signingUrl = origin + '/sign/' + token;
const updatedAt = '2026-12-10T12:00:00.000Z';
const intent = () => ({ submissionId: randomUUID(), recipientEmail });

// Exercise the real multipart request and response validators. Existing auth
// fixtures intercept every other non-loopback request, including unexpected URLs.
function providerFixture() {
  const recipient = {
    id: 77,
    role: 'SIGNER',
    email: recipientEmail,
    token,
    signingStatus: 'NOT_SIGNED',
    expired: null as string | null,
    expiresAt: null as string | null,
  };
  const envelope = {
    id: 'envelope_fixture',
    externalId: '',
    type: 'DOCUMENT',
    deletedAt: null,
    status: 'DRAFT',
    updatedAt,
    documentMeta: { distributionMethod: 'NONE' },
    recipients: [recipient],
    fields: [{ type: 'SIGNATURE', recipientId: recipient.id }],
  };
  const provider = {
    envelope,
    recipient,
    createCount: 0,
    paths: [] as string[],
    form: new FormData(),
    distribution: {} as Record<string, unknown>,
    fail: '',
    beforeRead: async () => {},
  };
  const other = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== origin) return other(input, init);
    const path = url.pathname;
    provider.paths.push(path);
    if (
      new Headers(init?.headers).get('Authorization') !== key ||
      init?.redirect !== 'error'
    )
      throw new Error('Missing authentication or unsafe redirect handling');
    if (path === '/api/v2/envelope/create') {
      provider.createCount++;
      provider.form = init?.body as FormData;
      if (provider.fail === 'refused')
        return Response.json({ recipientEmail }, { status: 400 });
      envelope.externalId = JSON.parse(
        String(provider.form.get('payload')),
      ).externalId;
      if (provider.fail === 'lost') throw new Error(recipientEmail + token);
      return Response.json({ id: envelope.id });
    }
    if (path === '/api/v2/envelope') {
      const match =
        provider.fail !== 'missing' &&
        url.searchParams.get('query') === envelope.externalId;
      return Response.json({
        data: match ? [envelope] : [],
        count: match ? 1 : 0,
      });
    }
    if (path === '/api/v2/envelope/distribute') {
      provider.distribution = JSON.parse(String(init?.body));
      envelope.status = 'PENDING';
      if (provider.fail === 'distribute')
        return Response.json({ token }, { status: 503 });
      return Response.json({
        success: true,
        id: envelope.id,
        recipients: [{ ...recipient, signingUrl }],
      });
    }
    if (path === '/api/v2/envelope/' + envelope.id) {
      await provider.beforeRead();
      if (provider.fail === 'read')
        return Response.json({ recipientEmail, token }, { status: 503 });
      return Response.json(envelope);
    }
    throw new Error('Unexpected provider action');
  });
  return provider;
}

describe('Optional Order signing', () => {
  let admin: Actor, creator: Actor, colleague: Actor, outsider: Actor;
  let shopId: string, productId: string;
  let provider: ReturnType<typeof providerFixture>;
  const submit = (): Promise<OrderReceipt> =>
    createOrder(creator, shopId, productId, 3);
  const url = (id: string) => '/api/orders/' + id + '/signing';
  const post = (id: string, input: object = intent(), actor = creator) =>
    request(app).post(url(id)).set('Cookie', actor.cookie).send(input);
  const get = (id: string, suffix = '', actor = admin) =>
    request(app)
      .get(url(id) + suffix)
      .set('Cookie', actor.cookie);
  const tenant = () => tenantRef(admin.tenantId);
  const saved = (id: string) => tenant().collection('orders').doc(id).get();

  beforeAll(async () => {
    admin = await registerAdmin();
    outsider = await registerAdmin();
    creator = await registerSalesman(admin);
    colleague = await registerSalesman(admin);
    shopId = (await createShop(admin)).id;
    productId = (await createProduct(admin, 'साबुन - Rose')).id;
  });
  beforeEach(() => {
    Object.assign(config, { DOCUMENSO_API_KEY: key });
    provider = providerFixture();
  });
  afterEach(() => {
    Object.assign(config, { DOCUMENSO_API_KEY: undefined });
    vi.restoreAllMocks();
  });

  it('does not contact the provider during submission, invalid input or unauthorized access', async () => {
    const { id } = await submit();
    await get(id).expect(200, {
      orderId: id,
      status: 'not_requested',
      updatedAt: null,
    });
    await request(app).post(url(id)).send(intent()).expect(401);
    for (const [actor, code] of [
      [colleague, 403],
      [outsider, 404],
    ] as const) {
      await post(id, intent(), actor).expect(code);
      await get(id, '', actor).expect(code);
      await get(id, '/link', actor).expect(code);
    }
    await post(id, { ...intent(), status: 'signed' }).expect(400);
    await post(id, { submissionId: randomUUID() }).expect(400);
    await post(randomUUID()).expect(404);
    Object.assign(config, { DOCUMENSO_API_KEY: undefined });
    await get(id, '', colleague).expect(403);
    await get(id).expect(200, {
      orderId: id,
      status: 'disabled',
      updatedAt: null,
    });
    await get(id, '/link').expect(409);
    await post(id).expect(503, { error: 'Order signing is not configured' });
    expect(provider.paths).toEqual([]);
    expect(
      (await tenant().collection('orderSignatures').doc(id).get()).exists,
    ).toBe(false);
  });

  it('shares one manual link across retries and an authorized return to detail, with no secret on other surfaces', async () => {
    const logs = vi.spyOn(console, 'log').mockImplementation(() => {});
    const order = await submit();
    const { id } = order;
    const input = intent();
    const link = { orderId: id, signingUrl };
    await post(id, input).expect(200, link).expect('Cache-Control', 'no-store');
    const payload = JSON.parse(String(provider.form.get('payload')));
    expect(payload).toMatchObject({
      type: 'DOCUMENT',
      visibility: 'ADMIN',
      recipients: [
        {
          email: recipientEmail,
          role: 'SIGNER',
          fields: [{ type: 'SIGNATURE', identifier: 0, page: 1 }],
        },
      ],
      meta: {
        reminderSettings: {
          sendAfter: { disabled: true },
          repeatEvery: { disabled: true },
        },
      },
    });
    expect(payload.title).toContain(payload.externalId);
    const pdf = provider.form.get('files') as File;
    expect(pdf.type).toBe('application/pdf');
    expect(await pdf.slice(0, 5).text()).toBe('%PDF-');
    expect(provider.distribution.envelopeId).toBe(provider.envelope.id);
    for (const meta of [payload.meta, provider.distribution.meta]) {
      expect(meta.distributionMethod).toBe('NONE');
      expect(meta.emailSettings.recipientSigningRequest).toBe(false);
      expect(
        Object.values(meta.emailSettings).every((value) => value === false),
      ).toBe(true);
    }
    await post(id, input).expect(200, link);
    await post(id, intent(), admin).expect(200, link);
    await get(id, '/link').expect(200, link);
    await post(id, {
      ...intent(),
      recipientEmail: 'different@example.org',
    }).expect(409);
    await get(id).expect(200, { orderId: id, status: 'pending', updatedAt });
    expect(provider.createCount).toBe(1);
    expect(
      provider.paths.filter((path) => path.endsWith('/distribute')),
    ).toHaveLength(1);
    const receipt = await tenant()
      .collection('commandReceipts')
      .doc(input.submissionId)
      .get();
    const record = await tenant().collection('orderSignatures').doc(id).get();
    expect(record.get('requestedBy')).toBe(creator.id);
    expect(record.get('envelopeId')).toBe(provider.envelope.id);
    const publicView = await request(app)
      .get('/api/orders/public/' + publicTokenFrom(order))
      .expect(200);
    const list = await request(app)
      .get('/api/orders')
      .set('Cookie', admin.cookie)
      .expect(200);
    const detail = await request(app)
      .get('/api/orders/' + id)
      .set('Cookie', admin.cookie)
      .expect(200);
    const privateData = JSON.stringify([
      receipt.data(),
      record.data(),
      logs.mock.calls,
    ]);
    const ordinary = JSON.stringify([publicView.body, list.body, detail.body]);
    for (const secret of [key, token, recipientEmail])
      expect(privateData + ordinary).not.toContain(secret);
    expect(ordinary).not.toContain(provider.envelope.id);
  });

  it.each(['signed', 'declined', 'expired', 'cancelled', 'failed'])(
    'reads repeated %s results without changing even one Order field',
    async (status) => {
      const { id } = await submit();
      const before = await saved(id);
      await post(id).expect(200);
      if (status === 'signed') {
        provider.envelope.status = 'COMPLETED';
        provider.recipient.signingStatus = 'SIGNED';
      } else if (status === 'declined') {
        provider.envelope.status = 'REJECTED';
        provider.recipient.signingStatus = 'REJECTED';
      } else if (status === 'expired')
        provider.recipient.expiresAt = '2020-01-01T00:00:00Z';
      else if (status === 'cancelled') provider.envelope.status = 'CANCELLED';
      else provider.envelope.status = 'COMPLETED'; // No verified signature.
      await get(id).expect(200, { orderId: id, status, updatedAt });
      await get(id, '', creator).expect(200, {
        orderId: id,
        status,
        updatedAt,
      });
      await get(id, '/link').expect(409);
      await post(id).expect(409);
      expect(provider.createCount).toBe(1);
      expect((await saved(id)).data()).toEqual(before.data());
    },
  );

  it('reconciles a lost creation by exact reference and never blindly creates another envelope', async () => {
    const { id } = await submit();
    const before = await saved(id);
    const input = intent();
    provider.fail = 'lost';
    await post(id, input).expect(503, {
      error: 'Order signing is unavailable',
    });
    await get(id).expect(200, { orderId: id, status: 'draft', updatedAt });
    await get(id, '/link').expect(409);
    expect(provider.paths).not.toContain('/api/v2/envelope/distribute');
    provider.fail = 'missing';
    await post(id, input).expect(503);
    provider.fail = '';
    await post(id, input).expect(200, { orderId: id, signingUrl });
    expect(provider.createCount).toBe(1);
    expect((await saved(id)).data()).toEqual(before.data());
  });

  it('retries an explicit refusal and recovers lost distribution without sending twice', async () => {
    const { id } = await submit();
    const input = intent();
    provider.fail = 'refused';
    await post(id, input).expect(503);
    provider.fail = 'distribute';
    await post(id, input).expect(503);
    provider.fail = '';
    await post(id, input).expect(200, { orderId: id, signingUrl });
    expect(provider.createCount).toBe(2);
    expect(
      provider.paths.filter((path) => path.endsWith('/distribute')),
    ).toHaveLength(1);
  });

  it('rejects unverified provider status and links, including recipient or Order mismatch', async () => {
    const { id } = await submit();
    await post(id).expect(200);
    provider.fail = 'read';
    await get(id).expect(503, { error: 'Order signing is unavailable' });
    await get(id, '/link').expect(503);
    provider.fail = '';
    provider.recipient.email = 'wrong@example.org';
    await get(id, '/link').expect(503);
    provider.recipient.email = recipientEmail;
    provider.envelope.externalId = randomUUID();
    provider.envelope.status = 'COMPLETED';
    provider.recipient.signingStatus = 'SIGNED';
    await get(id).expect(503);
  });

  it('keeps money and a cancellation hold intact through an outage and allows repayment independently', async () => {
    const order = await submit();
    const command = (action: string, body: object) =>
      request(app)
        .post('/api/orders/' + order.id + '/' + action)
        .set('Cookie', admin.cookie)
        .send({ submissionId: randomUUID(), ...body });
    await post(order.id).expect(200);
    provider.fail = 'read';
    await command('payments', {
      amountPaid: '7.20',
      paymentMethod: 'cash',
    }).expect(201);
    await command('start-preparing', { expectedVersion: 2 }).expect(200);
    await request(app)
      .post('/api/orders/public/request-cancellation')
      .send({ submissionId: randomUUID(), token: publicTokenFrom(order) })
      .expect(200);
    const held = (await saved(order.id)).data();
    expect(held).toMatchObject({
      activeHolds: ['cancellation'],
      paidAmount: '7.20',
      cancellationWindowExpiresAt: order.cancellationWindowExpiresAt,
    });
    await post(order.id).expect(503);
    await get(order.id).expect(503);
    expect((await saved(order.id)).data()).toEqual(held);
    await command('approve-cancellation', {
      expectedVersion: 4,
      reason: 'Shop owner requested cancellation',
    }).expect(200);
    await command('refunds', {
      expectedVersion: 5,
      refundMethod: 'cash',
      amount: '7.20',
    }).expect(201);
    provider.fail = '';
    provider.envelope.status = 'COMPLETED';
    provider.recipient.signingStatus = 'SIGNED';
    await get(order.id).expect(200, {
      orderId: order.id,
      status: 'signed',
      updatedAt,
    });
    expect((await saved(order.id)).data()).toMatchObject({
      cancellationRequest: 'approved',
      cancelledAt: expect.any(String),
      paidAmount: '7.20',
      refundedAmount: '7.20',
    });
  });

  it('keeps a single reservation across competing Admin and Creator requests', async () => {
    const { id } = await submit();
    const responses = await Promise.all([post(id), post(id, intent(), admin)]);
    expect(responses.some((response) => response.status === 200)).toBe(true);
    expect(provider.createCount).toBe(1);
    await get(id, '/link').expect(200, { orderId: id, signingUrl });
  });

  it('leaves only opaque provider purge handles after Tenant closure', async () => {
    const owner = await registerAdmin();
    const { id } = await createOrder(
      owner,
      (await createShop(owner)).id,
      (await createProduct(owner)).id,
    );
    await post(id, intent(), owner).expect(200);
    let eraseAfter = '';
    provider.beforeRead = async () => {
      const { body } = await request(app)
        .post('/api/tenant/closure')
        .set('Cookie', owner.cookie)
        .send({ submissionId: randomUUID(), confirm: true })
        .expect(200);
      eraseAfter = body.eraseAfter;
    };
    await get(id, '/link', owner).expect(401);
    expect(await eraseTenant(owner.tenantId, eraseAfter, false)).toBe(true);
    expect(
      (await tenantRef(owner.tenantId).collection('orderSignatures').get())
        .empty,
    ).toBe(true);
    const purge = await db
      .collection('documensoPurgeRequests')
      .doc(provider.envelope.externalId)
      .get();
    expect(purge.data()).toEqual({
      envelopeId: provider.envelope.id,
      requestedAt: eraseAfter,
    });
    // Replaying a snapshot taken before provider reconciliation must preserve
    // the authoritative queue and must not resurrect a completed purge.
    await purge.ref.delete();
    const restored = tenantRef(owner.tenantId);
    await restored.set(
      { id: owner.tenantId, status: 'closed' },
      { merge: true },
    );
    await restored.collection('orderSignatures').doc(id).set({
      tenantId: owner.tenantId,
      externalId: provider.envelope.externalId,
      envelopeId: null,
    });
    expect(await eraseTenant(owner.tenantId, eraseAfter, true)).toBe(true);
    expect((await purge.ref.get()).exists).toBe(false);
    expect((await restored.collection('orderSignatures').get()).empty).toBe(
      true,
    );
    expect(provider.paths.some((path) => path.endsWith('/delete'))).toBe(false);
  });

  it('places a single signing field after the last line and refuses unreadable glyphs', async () => {
    const order = await submit();
    const pdf = await signingPdf({
      ...order,
      items: Array(100).fill(order.items[0]),
    });
    expect(pdf.field.page).toBeGreaterThan(1);
    expect(pdf.bytes.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(
      pdf.field.page,
    );
    await expect(
      signingPdf({ ...order, shopName: '🧼' }),
    ).rejects.toMatchObject({ status: 422 });
  });
});
