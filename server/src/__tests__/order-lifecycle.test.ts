import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  orderReceiptSchema,
  type OrderReceipt,
  type OrderTransitionAction,
} from '@sales-app/shared';
import { tenantRef } from '../db/schema.js';
import { retailerCancellationAction } from '../services/order-policy.js';
import { orders } from '../services/order.service.js';
import {
  createOrder,
  createProduct,
  createShop,
  missingEvidence,
  orderBody,
  publicTokenFrom,
  registerAdmin,
  registerSalesman,
  type Actor,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';

describe('Order lifecycle commands', () => {
  let admin: Actor, seller: Actor, outsider: Actor;
  let shopId: string, productId: string;
  beforeAll(async () => {
    [admin, outsider] = await Promise.all([registerAdmin(), registerAdmin()]);
    seller = await registerSalesman(admin);
    shopId = (await createShop(admin)).id;
    productId = (await createProduct(admin)).id;
  });

  const submit = (): Promise<OrderReceipt> =>
    createOrder(seller, shopId, productId);
  const saved = (id: string) => orders(admin.tenantId).doc(id);
  const mutation = (expectedVersion: number) => ({
    submissionId: randomUUID(),
    expectedVersion,
  });
  const reason = 'Internal decision after checking with the Shop';
  const decision = (version: number) => ({ ...mutation(version), reason });
  const post = (path: string, body: object, actor = admin) =>
    request(app)
      .post('/api/' + path)
      .set('Cookie', actor.cookie)
      .send(body);
  const change = (
    id: string,
    action: OrderTransitionAction,
    input: object,
    actor = admin,
  ) => post('orders/' + id + '/' + action, input, actor);
  const read = async (id: string, actor = admin) =>
    (
      await request(app)
        .get('/api/orders/' + id)
        .set('Cookie', actor.cookie)
        .expect(200)
    ).body;
  const publicInput = (order: OrderReceipt) => ({
    token: publicTokenFrom(order),
    submissionId: randomUUID(),
  });
  const direct = (order: OrderReceipt) =>
    request(app).post('/api/orders/public/cancel').send(publicInput(order));
  const ask = (order: OrderReceipt, input = publicInput(order)) =>
    request(app).post('/api/orders/public/request-cancellation').send(input);
  const track = async (order: OrderReceipt) =>
    (
      await request(app)
        .get('/api/orders/public/' + publicTokenFrom(order))
        .expect(200)
    ).body;
  const prepare = (id: string, version = 1) =>
    change(id, 'start-preparing', mutation(version));
  const ready = async (id: string) => {
    await prepare(id).expect(200);
    await change(id, 'ready-for-dispatch', mutation(2)).expect(200);
  };

  it('keeps the business display name from submission on internal and Retailer summaries', async () => {
    const order = await submit();
    expect(order.businessName).toBe('Sales');
    await tenantRef(admin.tenantId).update({ name: 'Renamed business' });
    expect((await read(order.id)).businessName).toBe(order.businessName);
    expect((await track(order)).businessName).toBe(order.businessName);
  });

  it('only allows the next named step and retains one event per advance', async () => {
    const order = await submit();
    const { id } = order;
    const steps = [
      'start-preparing',
      'ready-for-dispatch',
      'dispatch',
      'deliver',
    ] as const;
    const stages = [
      'not_started',
      'preparing',
      'ready_for_dispatch',
      'dispatched',
      'delivered',
    ];
    for (let i = 0; i < stages.length; i++) {
      const detail = await read(id);
      expect(detail).toMatchObject({
        version: i + 1,
        fulfilmentStage: stages[i],
        items: order.items,
      });
      const allowed = detail.allowedActions;
      expect(allowed.includes('cancel')).toBe(i < 3);
      expect(
        allowed.filter((a: string) => steps.some((step) => step === a)),
      ).toEqual(i < steps.length ? [steps[i]] : []);
      for (const step of steps)
        if (step !== steps[i])
          await change(id, step, mutation(i + 1)).expect(409);
      if (i >= 3) {
        await change(id, 'cancel', decision(i + 1)).expect(409);
        expect((await track(order)).cancellationAction).toBeNull();
        await ask(order).expect(409);
      }
      if (i < steps.length) {
        const input = mutation(i + 1);
        const first = await change(id, steps[i], input).expect(200);
        await change(id, steps[i], input).expect(200, first.body);
      }
    }
    const { history } = await read(id);
    expect(history).toHaveLength(stages.length);
    for (let i = 0; i < steps.length; i++) {
      expect(history[i]).toMatchObject({
        version: 5 - i,
        actorUserId: admin.id,
        eventType: 'fulfilment_advanced',
        createdAt: expect.any(String),
        fulfilmentStage: stages[4 - i],
      });
    }
  });

  it('requires the live Tenant Admin, a reason and the current version, and never accepts line edits', async () => {
    const { id } = await submit();
    for (const action of [
      'start-preparing',
      'cancel',
      'correct-fulfilment',
      'release-for-fulfilment',
      'approve-cancellation',
      'reject-cancellation',
    ] as const)
      await change(id, action, decision(1), seller).expect(403);
    await change(id, 'cancel', decision(1), outsider).expect(404);
    await request(app)
      .post('/api/orders/' + id + '/cancel')
      .send(decision(1))
      .expect(401);
    for (const input of [
      { ...mutation(1), reason: ' ' },
      { ...decision(1), items: [] },
      { ...decision(1), cancelledAt: new Date().toISOString() },
    ])
      await change(id, 'cancel', input).expect(400);
    await prepare(id).expect(200);
    await change(id, 'cancel', decision(1)).expect(409);
    expect((await read(id)).cancelledAt).toBeNull();
  });

  it('corrects a superseded stage despite intervening money events, retaining cancellation boundaries and prior facts', async () => {
    const order = await submit();
    const { id } = order;
    await prepare(id).expect(200);
    await post('orders/' + id + '/mark-paid', {
      submissionId: randomUUID(),
      paymentMethod: 'cash',
    }).expect(201);
    const correction = {
      ...decision(3),
      expectedStage: 'preparing',
      targetStage: 'not_started',
      confirmed: true,
    };
    for (const invalid of [
      { reason: '' },
      { confirmed: false },
      { confirmed: undefined },
    ])
      await change(id, 'correct-fulfilment', {
        ...correction,
        ...invalid,
      }).expect(400);
    for (const invalid of [
      { expectedStage: 'delivered' },
      { expectedVersion: 2 },
      { targetStage: 'preparing' },
    ])
      await change(id, 'correct-fulfilment', {
        ...correction,
        ...invalid,
      }).expect(409);
    await change(id, 'correct-fulfilment', correction).expect(200);
    const detail = await read(id);
    expect(detail).toMatchObject({
      version: 4,
      fulfilmentStage: 'not_started',
      paymentStatus: 'paid',
      paidAmount: order.totalAmount,
      refundStatus: null,
      items: order.items,
    });
    expect(detail.history).toMatchObject([
      {
        eventType: 'fulfilment_corrected',
        version: 4,
        actorUserId: admin.id,
        reason,
        supersedesVersion: 2,
      },
      {
        eventType: 'fulfilment_advanced',
        version: 2,
        fulfilmentStage: 'preparing',
      },
      { eventType: 'submitted', version: 1 },
    ]);
    const field = await read(id, seller);
    expect(field.fulfilmentStage).toBe('not_started');
    expect(field.history[0]).toMatchObject({
      eventType: 'fulfilment_corrected',
      fulfilmentStage: 'not_started',
      supersedesVersion: 2,
    });
    expect(field.history[1]).toMatchObject({
      version: 2,
      fulfilmentStage: 'preparing',
    });
    expect(JSON.stringify(field)).not.toContain(reason);
    expect(field).not.toHaveProperty('allowedActions');
    await direct(order).expect(409);
    expect((await track(order)).cancellationAction).toBe('request');
    await prepare(id, 4).expect(200);
    await change(id, 'correct-fulfilment', {
      ...correction,
      ...decision(5),
      targetStage: 'dispatched',
    }).expect(200);
    await change(id, 'correct-fulfilment', {
      ...correction,
      ...decision(6),
      expectedStage: 'dispatched',
      targetStage: 'ready_for_dispatch',
    }).expect(200);
    const summary = await track(order);
    expect(summary).toMatchObject({
      cancellationAction: null,
      fulfilmentStage: 'ready_for_dispatch',
      paymentStatus: 'paid',
      cancellationWindowExpiresAt: order.cancellationWindowExpiresAt,
    });
    expect(JSON.stringify(summary)).not.toContain(reason);
    await ask(order).expect(409);
    await change(id, 'dispatch', mutation(7)).expect(200);
  });

  it('cancels a paid Order after 24 hours, with no automatic repayment or further fulfilment', async () => {
    const order = await submit();
    const { id } = order;
    await ready(id);
    await post('orders/' + id + '/payments', {
      submissionId: randomUUID(),
      amountPaid: '5',
      paymentMethod: 'cash',
    }).expect(201);
    const expires = new Date(Date.now() - 1000).toISOString();
    await saved(id).update({ cancellationWindowExpiresAt: expires });
    await ask(order).expect(409);
    const input = decision(4);
    const { body } = await change(id, 'cancel', input).expect(200);
    expect(body).toMatchObject({
      version: 5,
      paidAmount: '5.00',
      outstandingAmount: '0.00',
      refundStatus: 'due',
      refundDue: '5.00',
      fulfilmentStage: 'ready_for_dispatch',
    });
    await change(id, 'cancel', input).expect(200, body);
    await change(id, 'cancel', decision(5)).expect(409);
    await change(id, 'dispatch', mutation(5)).expect(409);
    expect(await read(id)).toMatchObject({
      items: order.items,
      allowedActions: [],
      refunds: [],
    });
    expect((await read(id)).history[0]).toMatchObject({
      eventType: 'admin_cancelled',
      actorUserId: admin.id,
      reason,
    });
    expect(JSON.stringify(await track(order))).not.toContain(reason);
  });

  it('allows the Admin to cancel after an audited false dispatch while Retailer rights stay closed', async () => {
    const order = await submit();
    const { id } = order;
    await ready(id);
    await change(id, 'dispatch', mutation(3)).expect(200);
    await change(id, 'cancel', decision(4)).expect(409);
    await change(id, 'correct-fulfilment', {
      ...decision(4),
      reason:
        'The dispatch was recorded on the wrong Order. Goods are still here.',
      expectedStage: 'dispatched',
      targetStage: 'ready_for_dispatch',
      confirmed: true,
    }).expect(200);
    await direct(order).expect(409);
    await ask(order).expect(409);
    await change(id, 'cancel', decision(5)).expect(200);
    expect((await read(id)).history.slice(0, 3)).toMatchObject([
      { eventType: 'admin_cancelled', reason },
      { eventType: 'fulfilment_corrected', supersedesVersion: 4 },
      { eventType: 'fulfilment_advanced', fulfilmentStage: 'dispatched' },
    ]);
  });

  it.each(['approve', 'reject'] as const)(
    'keeps a 23:59 request held past expiry until the Admin chooses %s',
    async (choice) => {
      const order = await submit();
      const { id } = order;
      await ask(order).expect(409);
      await prepare(id).expect(200);
      await post('orders/' + id + '/mark-paid', {
        submissionId: randomUUID(),
        paymentMethod: 'cash',
      }).expect(201);
      const persisted = (await saved(id).get()).data()!;
      const deadline = Date.parse(order.cancellationWindowExpiresAt);
      expect(
        retailerCancellationAction(
          persisted,
          new Date(deadline - 1).toISOString(),
        ),
      ).toBe('request');
      expect(
        retailerCancellationAction(persisted, new Date(deadline).toISOString()),
      ).toBeNull();
      await saved(id).update({
        cancellationWindowExpiresAt: new Date(
          Date.now() + 60_000,
        ).toISOString(),
      });
      const input = publicInput(order);
      await ask(order, input).expect(200);
      await ask(order).expect(409);
      await saved(id).update({
        cancellationWindowExpiresAt: new Date(Date.now() - 1).toISOString(),
      });
      await ask(order, input).expect(200);
      const summary = await track(order);
      expect(summary).toMatchObject({
        cancellationRequest: 'pending',
        cancellationAction: null,
        fulfilmentStage: 'preparing',
      });
      for (const field of [
        'history',
        'activeHolds',
        'visitId',
        'reason',
        'actorUserId',
        'allowedActions',
      ])
        expect(summary).not.toHaveProperty(field);
      const queued = await read('?status=cancellation');
      expect(queued.orders).toContainEqual(
        expect.objectContaining({ id, activeHolds: ['cancellation'] }),
      );
      const notices = await tenantRef(admin.tenantId)
        .collection('notifications')
        .where('relatedEntityId', '==', id)
        .where('userId', '==', admin.id)
        .where('type', '==', 'order_status')
        .get();
      expect(notices.size).toBe(1);
      await change(id, 'ready-for-dispatch', mutation(4)).expect(409);
      await change(id, 'correct-fulfilment', {
        ...decision(4),
        confirmed: true,
        expectedStage: 'preparing',
        targetStage: 'delivered',
      }).expect(409);
      const action =
        choice === 'approve' ? 'approve-cancellation' : 'reject-cancellation';
      await change(id, action, mutation(4)).expect(400);
      const review = decision(4);
      const { body } = await change(id, action, review).expect(200);
      await change(id, action, review).expect(200, body);
      expect(body.activeHolds).toEqual([]);
      expect(body.fulfilmentStage).toBe('preparing');
      expect(body.cancellationRequest).toBe(
        choice === 'approve' ? 'approved' : 'rejected',
      );
      expect((await track(order)).cancellationRequest).toBe(
        body.cancellationRequest,
      );
      if (choice === 'approve') {
        expect(body).toMatchObject({
          cancelledAt: expect.any(String),
          refundStatus: 'due',
          refundDue: order.totalAmount,
        });
      } else {
        expect(body.cancelledAt).toBeNull();
        await change(id, 'ready-for-dispatch', mutation(5)).expect(200);
      }
    },
  );

  it('records an independent Admin cancellation without inventing an approval', async () => {
    const order = await submit();
    await prepare(order.id).expect(200);
    await ask(order).expect(200);
    await change(order.id, 'cancel', decision(3)).expect(200);
    expect(await track(order)).toMatchObject({
      cancelledAt: expect.any(String),
      cancellationRequest: 'superseded',
    });
    const detail = await read(order.id);
    expect(detail.history.slice(0, 2)).toMatchObject([
      { eventType: 'admin_cancelled', reason },
      { eventType: 'cancellation_requested', actorUserId: null },
    ]);
  });

  it.each(['direct', 'request', 'admin'] as const)(
    'allows exactly one of competing %s cancellation and fulfilment',
    async (kind) => {
      const order = await submit();
      const { id } = order;
      if (kind !== 'direct') await ready(id);
      const results = await Promise.all([
        kind === 'direct' ? prepare(id) : change(id, 'dispatch', mutation(3)),
        kind === 'direct'
          ? direct(order)
          : kind === 'request'
            ? ask(order)
            : change(id, 'cancel', decision(3)),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const state = await read(id);
      expect(state.version).toBe(kind === 'direct' ? 2 : 4);
      if (results[0].status === 200)
        expect(state).toMatchObject({
          fulfilmentStage: kind === 'direct' ? 'preparing' : 'dispatched',
          cancelledAt: null,
          activeHolds: [],
        });
      else if (kind === 'request')
        expect(state).toMatchObject({
          fulfilmentStage: 'ready_for_dispatch',
          activeHolds: ['cancellation'],
        });
      else expect(state.cancelledAt).toBeTruthy();
    },
  );

  it('requires a new request after rejection and preserves each decision without retrying a settled submission', async () => {
    const order = await submit();
    const { id } = order;
    await prepare(id).expect(200);
    const input = publicInput(order);
    await ask(order, input).expect(200);
    const rejected = decision(3);
    await change(id, 'reject-cancellation', rejected).expect(200);
    await ask(order, input).expect(200);
    expect(await track(order)).toMatchObject({
      cancellationRequest: 'rejected',
      cancellationAction: 'request',
    });
    await ask(order).expect(200);
    await change(id, 'reject-cancellation', rejected).expect(200);
    expect((await read(id)).history.slice(0, 3)).toMatchObject([
      { eventType: 'cancellation_requested', activeHolds: ['cancellation'] },
      { eventType: 'cancellation_rejected', activeHolds: [], reason },
      { eventType: 'cancellation_requested', activeHolds: ['cancellation'] },
    ]);
  });

  async function linkedOrder() {
    const { body: visit } = await post(
      'visits',
      { submissionId: randomUUID(), shopId, ...missingEvidence },
      seller,
    ).expect(201);
    const body = {
      ...orderBody(shopId, productId),
      intakeMethod: 'in_person',
      visitId: visit.id,
    };
    const { body: receipt } = await post('orders', body, seller).expect(201);
    const order = orderReceiptSchema.parse(receipt);
    expect(order.activeHolds).toEqual(['visit_review']);
    return { order, visitId: visit.id as string, body };
  }
  const review = (
    visitId: string,
    decision: string,
    actor = admin,
    submissionId = randomUUID(),
  ) =>
    post(
      'visits/' + visitId + '/review',
      { submissionId, decision, reason },
      actor,
    );

  it('waits for the late Order before reviewing an expired Session and never reopens it', async () => {
    const { body: visit } = await post(
      'visits',
      { submissionId: randomUUID(), shopId, ...missingEvidence },
      seller,
    ).expect(201);
    await review(visit.id, 'accept').expect(409);
    const ref = tenantRef(admin.tenantId).collection('visits').doc(visit.id);
    const endedAt = new Date().toISOString();
    await ref.update({ sessionStatus: 'expired', endedAt, expiresAt: endedAt });
    await review(visit.id, 'reject').expect(409);
    const { body: order } = await post(
      'orders',
      {
        ...orderBody(shopId, productId),
        intakeMethod: 'in_person',
        visitId: visit.id,
      },
      seller,
    ).expect(201);
    expect(order.activeHolds).toEqual(['visit_review']);
    await review(visit.id, 'accept').expect(200);
    expect((await ref.get()).data()).toMatchObject({
      sessionStatus: 'expired',
      endedAt,
      reviewStatus: 'admin_accepted',
    });
    await prepare(order.id, 2).expect(200);
  });

  it('hands a rejected Visit to Order review atomically and idempotently without losing the Visit rejection', async () => {
    const { order, visitId, body } = await linkedOrder();
    const { id } = order;
    await prepare(id).expect(409);
    await review(visitId, 'reject', seller).expect(403);
    await review(visitId, 'reject', outsider).expect(404);
    const key = randomUUID();
    const result = await review(visitId, 'reject', admin, key).expect(200);
    expect(result.body).toMatchObject({
      reviewStatus: 'admin_rejected',
      orders: [{ id, activeHolds: ['order_review'], cancelledAt: null }],
    });
    await review(visitId, 'reject', admin, key).expect(200, result.body);
    await review(visitId, 'accept').expect(409);
    await post('orders', body, seller).expect(201, order);
    await prepare(id, 2).expect(409);
    const queue = await read('?status=order_review');
    expect(queue.orders).toContainEqual(expect.objectContaining({ id }));
    const detail = await read(id);
    expect(detail).toMatchObject({
      creatorName: seller.email.split('@')[0],
      creatorRole: 'salesman',
      visitId,
    });
    expect(detail.visit).toEqual({
      startedAt: expect.any(String),
      reviewStatus: 'admin_rejected',
      failureReasons: ['missing_readings', 'missing_photo', 'untrusted_shop'],
      hadLivePhoto: false,
      missingPhotoReason: 'permission_denied',
    });
    expect(detail.history[0]).toMatchObject({
      eventType: 'visit_rejected',
      reason,
      createdAt: result.body.resolvedAt,
    });
    expect((await read(id, seller)).visit).toEqual({
      startedAt: detail.visit.startedAt,
      reviewStatus: 'admin_rejected',
      resolvedAt: result.body.resolvedAt,
      lateCompletedAt: null,
    });
    await change(id, 'release-for-fulfilment', mutation(2)).expect(400);
    const release = decision(2);
    const released = await change(id, 'release-for-fulfilment', release).expect(
      200,
    );
    expect(released.body.activeHolds).toEqual([]);
    await change(id, 'release-for-fulfilment', release).expect(
      200,
      released.body,
    );
    await prepare(id, 3).expect(200);
    const visit = (
      await tenantRef(admin.tenantId).collection('visits').doc(visitId).get()
    ).data();
    const due = new Date(result.body.resolvedAt);
    due.setUTCFullYear(due.getUTCFullYear() + 1);
    expect(visit).toMatchObject({
      reviewStatus: 'admin_rejected',
      reviewedByUserId: admin.id,
      reviewReason: reason,
      purgeAfter: due.toISOString(),
      resolvedAt: result.body.resolvedAt,
      orderId: id,
    });
    expect((await read(id)).history).toMatchObject([
      { eventType: 'fulfilment_advanced' },
      { eventType: 'order_released', reason, activeHolds: [] },
      { eventType: 'visit_rejected', reason, activeHolds: ['order_review'] },
      { eventType: 'submitted', activeHolds: ['visit_review'] },
    ]);
    expect(JSON.stringify(await read(id, seller))).not.toContain(reason);
    expect(JSON.stringify(await track(order))).not.toMatch(
      /visit_review|order_review|rejected/,
    );
  });

  it('allows paid cancellation in lieu of Order release without changing the Visit', async () => {
    const { order, visitId } = await linkedOrder();
    const { id } = order;
    await review(visitId, 'reject').expect(200);
    await post('orders/' + id + '/mark-paid', {
      submissionId: randomUUID(),
      paymentMethod: 'cash',
    }).expect(201);
    const { body } = await change(id, 'cancel', decision(3)).expect(200);
    expect(body).toMatchObject({
      activeHolds: [],
      refundDue: order.totalAmount,
      cancelledAt: expect.any(String),
    });
    await change(id, 'release-for-fulfilment', decision(4)).expect(409);
    expect(
      (
        await tenantRef(admin.tenantId).collection('visits').doc(visitId).get()
      ).get('reviewStatus'),
    ).toBe('admin_rejected');
  });

  it('ends Order review when the Retailer cancels after Visit rejection, retaining the rejection history', async () => {
    const { order, visitId } = await linkedOrder();
    await review(visitId, 'reject').expect(200);
    await direct(order).expect(200);
    const detail = await read(order.id);
    expect(detail).toMatchObject({
      cancelledAt: expect.any(String),
      activeHolds: [],
      allowedActions: [],
    });
    expect(detail.history.slice(0, 2)).toMatchObject([
      { eventType: 'retailer_cancelled', activeHolds: [] },
      { eventType: 'visit_rejected', reason, activeHolds: ['order_review'] },
    ]);
    expect((await track(order)).cancellationAction).toBeNull();
  });

  it('leaves an independent Retailer cancellation terminal when the Visit is subsequently resolved', async () => {
    const { order, visitId } = await linkedOrder();
    await direct(order).expect(200);
    await review(visitId, 'reject').expect(200);
    const detail = await read(order.id);
    expect(detail).toMatchObject({
      cancelledAt: expect.any(String),
      activeHolds: [],
      allowedActions: [],
    });
    expect(detail.history[1]).toMatchObject({
      eventType: 'retailer_cancelled',
      activeHolds: ['visit_review'],
    });
  });

  it.each(['accept', 'reject'] as const)(
    'preserves a concurrent Cancellation Hold through Visit %s and Order release',
    async (choice) => {
      const { order, visitId } = await linkedOrder();
      const { id } = order;
      // A fresh Visit Hold itself prevents starting. Seed work already in
      // progress to exercise composition through the real review commands.
      await saved(id).update({
        fulfilmentStage: 'preparing',
        fulfilmentStartedAt: order.createdAt,
      });
      await ask(order).expect(200);
      const result = await review(visitId, choice).expect(200);
      expect(result.body.orders[0].activeHolds).toEqual(
        choice === 'accept'
          ? ['cancellation']
          : ['cancellation', 'order_review'],
      );
      let version = 3;
      if (choice === 'reject') {
        await change(id, 'release-for-fulfilment', decision(version++)).expect(
          200,
        );
        expect((await read(id)).activeHolds).toEqual(['cancellation']);
      }
      await change(id, 'ready-for-dispatch', mutation(version)).expect(409);
      await change(id, 'reject-cancellation', decision(version++)).expect(200);
      await change(id, 'ready-for-dispatch', mutation(version)).expect(200);
    },
  );

  it.each(['approve-cancellation', 'reject-cancellation'] as const)(
    'resolves only the Cancellation Hold for %s',
    async (action) => {
      const { order, visitId } = await linkedOrder();
      await saved(order.id).update({
        fulfilmentStage: 'preparing',
        fulfilmentStartedAt: order.createdAt,
      });
      await ask(order).expect(200);
      const { body } = await change(order.id, action, decision(2)).expect(200);
      expect(body.activeHolds).toEqual(['visit_review']);
      await review(visitId, 'accept').expect(200);
      expect((await read(order.id)).activeHolds).toEqual([]);
    },
  );
});
