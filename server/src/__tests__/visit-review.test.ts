import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { adminVisitDetailSchema, visitListSchema } from '@sales-app/shared';
import { db } from '../db/connection.js';
import { tenantRef } from '../db/schema.js';
import { retentionJobs, retentionKey } from '../services/retention.js';
import {
  purgeVisitEvidence,
  updateVisitRetention,
  visitEvidencePurgeAfter,
} from '../services/visit-photo.service.js';
import {
  createProduct,
  createShop,
  missingEvidence,
  orderBody,
  registerAdmin,
  registerSalesman,
  type Actor,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';
import { prepareTrustedVisit } from './helpers/visit-evidence.js';

describe('Admin Visit history and decisions', () => {
  let admin: Actor, seller: Actor, teammate: Actor, outsider: Actor;
  let productId: string;
  beforeAll(async () => {
    admin = await registerAdmin();
    seller = await registerSalesman(admin);
    teammate = await registerSalesman(admin);
    outsider = await registerAdmin();
    productId = (await createProduct(admin)).id;
  });

  const base = '/api/visits';
  const reason = 'Store closed early';
  const notes = 'Private check-in note';
  const tenant = () => tenantRef(admin.tenantId);
  const ref = (id: string) => tenant().collection('visits').doc(id);
  const detail = (id: string, who = admin) =>
    request(app)
      .get(base + '/' + id)
      .set('Cookie', who.cookie);
  const list = (params: object, who = admin) =>
    request(app).get(base).query(params).set('Cookie', who.cookie);
  const send = (url: string, who: Actor, fields: object = {}) =>
    request(app)
      .post(url)
      .set('Cookie', who.cookie)
      .send({ submissionId: randomUUID(), ...fields });
  const start = (shopId: string, who = seller) =>
    send(base, who, { shopId, ...missingEvidence, notes }).expect(201);
  const close = (id: string, who = admin, fields: object = {}) =>
    send(base + '/' + id + '/force-close', who, { reason, ...fields });
  const finish = (id: string, who = seller, fields: object = {}) =>
    send(base + '/' + id + '/complete', who, fields);
  const review = (id: string, decision = 'accept', fields: object = {}) =>
    send(base + '/' + id + '/review', admin, { decision, reason, ...fields });
  const order = (shopId: string, visitId: string) =>
    send('/api/orders', seller, {
      ...orderBody(shopId, productId),
      intakeMethod: 'in_person',
      visitId,
    });
  const notices = async (actor: Actor, id: string) => {
    const { body } = await request(app)
      .get('/api/notifications?limit=100')
      .set('Cookie', actor.cookie)
      .expect(200);
    return body.notifications.filter(
      (n: { relatedEntityId: string }) => n.relatedEntityId === id,
    );
  };

  it('pages only actionable attempts and keeps private evidence out of the list', async () => {
    const shop = await createShop(admin, 'North Corner');
    const first = (await start(shop.id)).body;
    await finish(first.id).expect(200);
    const second = (await start(shop.id)).body;
    await finish(second.id).expect(200);
    const active = (await start(shop.id, teammate)).body;
    await request(app)
      .get(base + '/' + first.id)
      .expect(401);
    await detail(first.id, seller).expect(403);
    await detail(first.id, outsider).expect(404);
    await detail(randomUUID()).expect(404);
    await list({ queue: 'review' }, seller).expect(403);
    await list({ queue: 'review', reviewStatus: 'admin_accepted' }).expect(400);
    const query = {
      search: 'nOr',
      shopId: shop.id,
      queue: 'review',
      from: first.startedAt,
      limit: 1,
    };
    const { body, text } = await list(query).expect(200);
    const page = visitListSchema.parse(body);
    expect(page.pagination.totalCount).toBe(2);
    expect(page.visits).toMatchObject([
      {
        id: second.id,
        salesmanName: seller.email.split('@')[0],
        canReview: true,
      },
    ]);
    expect(text).not.toMatch(
      /notes|photo|evidence|latitude|readings|referenceLocation/i,
    );
    const cursor = page.pagination.nextCursor;
    expect(
      (await list({ ...query, cursor }).expect(200)).body.visits,
    ).toMatchObject([{ id: first.id }]);
    await list({ ...query, search: 'Corner', cursor }).expect(400);
    expect(
      (await list({ ...query, salesmanId: teammate.id }).expect(200)).body
        .visits,
    ).toEqual([]);
    expect((await list(query, outsider).expect(200)).body.visits).toEqual([]);
    await review(active.id).expect(409);
    const result = await detail(active.id)
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(adminVisitDetailSchema.parse(result.body)).toMatchObject({
      canForceClose: true,
      canReview: false,
      photoDimensions: null,
      order: null,
      notes,
      reference: shop.referenceLocation,
      evidence: {
        readings: [],
        photo: missingEvidence.photo,
        policyVersion: 1,
      },
    });
    expect(result.text).not.toMatch(
      /purgeAfter|disputeOpen|legalHold|photoId|objectId/,
    );
  });

  it('resolves a completed attempt without an Order once and keeps its deadline through a hold', async () => {
    const shop = await createShop(admin, 'Harbour Stores');
    const {
      body: { id },
    } = await start(shop.id);
    await finish(id, admin).expect(403);
    await finish(id, teammate).expect(404);
    const input = { submissionId: randomUUID() };
    const { body } = await finish(id, seller, input).expect(200);
    await finish(id, seller, input).expect(200, body);
    await close(id).expect(409);
    await order(shop.id, id).expect(409);
    const decision = { submissionId: randomUUID() };
    const { body: accepted } = await review(id, 'accept', decision).expect(200);
    expect(accepted).toMatchObject({
      reviewStatus: 'admin_accepted',
      orders: [],
    });
    await review(id, 'accept', decision).expect(200, accepted);
    await review(id, 'reject').expect(409);
    const { tenantId } = admin;
    const due = visitEvidencePurgeAfter(accepted.resolvedAt);
    const key = retentionKey({ kind: 'visit', tenantId, id });
    expect((await retentionJobs.doc(key).get()).get('dueAt')).toBe(due);
    expect(await notices(seller, id)).toMatchObject([
      { type: 'visit_status', destination: 'visit_detail' },
    ]);
    const hold = (legalHold: boolean) =>
      db.runTransaction((tx) =>
        updateVisitRetention(tx, tenantId, id, { legalHold }),
      );
    await hold(true);
    expect(await purgeVisitEvidence(tenantId, id, due, false)).toBe('blocked');
    const reviewed = (await detail(id).expect(200)).body;
    expect(reviewed).toMatchObject({
      canReview: false,
      reviewedByUserId: admin.id,
      reviewReason: reason,
      reviewStatus: 'admin_accepted',
      resolvedAt: accepted.resolvedAt,
      notes,
    });
    await hold(false);
    expect((await ref(id).get()).get('purgeAfter')).toBe(due);
    await purgeVisitEvidence(tenantId, id, due, false);
    expect((await detail(id).expect(200)).body).toMatchObject({
      evidence: null,
      reference: null,
      notes: null,
      evidencePurgedAt: due,
      reviewReason: reason,
      reviewStatus: 'admin_accepted',
    });
    expect(
      (
        await list({
          search: 'harbour',
          reviewStatus: 'admin_accepted',
        }).expect(200)
      ).body.visits,
    ).toMatchObject([{ id }]);
  });

  it('audits a reasoned force-close once and holds even a trusted late Order without touching the successor', async () => {
    const trusted = await prepareTrustedVisit(admin, seller);
    await trusted.upload().expect(200);
    const {
      body: { id },
    } = await trusted.start().expect(201);
    const shopId = trusted.shop.id;
    await close(id, seller).expect(403);
    await close(id, outsider).expect(404);
    await close(id, admin, { reason: ' ' }).expect(400);
    const input = { submissionId: randomUUID() };
    const { body: closed } = await close(id, admin, input).expect(200);
    await close(id, admin, input).expect(200, closed);
    await close(id).expect(409);
    await review(id).expect(409);
    expect(await notices(seller, id)).toMatchObject([
      { type: 'visit_status', destination: 'visit_detail' },
    ]);
    const successor = (await start(shopId, teammate)).body;
    const { body: linked } = await order(shopId, id).expect(201);
    expect(linked.activeHolds).toEqual(['visit_review']);
    const state = (await detail(id).expect(200)).body;
    expect(state).toMatchObject({
      sessionStatus: 'force_closed',
      endedAt: closed.endedAt,
      lateCompletedAt: linked.createdAt,
      forceClosedByUserId: admin.id,
      forceCloseReason: reason,
      canReview: true,
      canForceClose: false,
      reviewStatus: 'review_required',
      resolvedAt: null,
      order: { id: linked.id, activeHolds: ['visit_review'] },
      photoDimensions: { width: 80, height: 60 },
      failureReasons: ['late_completion'],
    });
    await finish(id).expect(409);
    await review(id, 'reject').expect(200);
    const rejected = (await detail(id).expect(200)).body;
    expect(rejected).toMatchObject({
      sessionStatus: 'force_closed',
      endedAt: closed.endedAt,
      reviewStatus: 'admin_rejected',
      order: {
        id: linked.id,
        activeHolds: ['order_review'],
        cancelledAt: null,
      },
    });
    expect(
      (await tenant().collection('activeVisits').doc(shopId).get()).get(
        'visitId',
      ),
    ).toBe(successor.id);
    const events = await tenant()
      .collection('auditLogs')
      .where('entityId', '==', id)
      .get();
    expect(events.docs.map((doc) => doc.get('eventType')).sort()).toEqual([
      'admin_rejected',
      'force_closed',
      'late_completion',
    ]);
    for (const actor of [admin, seller]) {
      expect(await notices(actor, linked.id)).toContainEqual(
        expect.objectContaining({
          destination: 'order_detail',
          type: 'order_status',
        }),
      );
    }
  });

  it('keeps the original timeout on a late finish without an Order and permits Admin review', async () => {
    const shop = await createShop(admin);
    const {
      body: { id },
    } = await start(shop.id);
    const expiresAt = new Date(Date.now() - 1000).toISOString();
    await ref(id).update({ expiresAt });
    expect((await detail(id).expect(200)).body).toMatchObject({
      endedAt: expiresAt,
      sessionStatus: 'expired',
      canForceClose: false,
      canReview: false,
    });
    await close(id).expect(409);
    const { body: late } = await finish(id).expect(200);
    expect(late).toMatchObject({
      sessionStatus: 'expired',
      endedAt: expiresAt,
      lateCompletedAt: expect.any(String),
    });
    await start(shop.id, teammate);
    await order(shop.id, id).expect(409);
    await review(id).expect(200);
    expect((await detail(id).expect(200)).body).toMatchObject({
      sessionStatus: 'expired',
      endedAt: expiresAt,
      lateCompletedAt: late.lateCompletedAt,
      reviewStatus: 'admin_accepted',
    });
  });

  it('commits one competing finish and one review, with or without a linked Order', async () => {
    const shop = await createShop(admin);
    const {
      body: { id },
    } = await start(shop.id);
    const [withoutOrder, withOrder] = await Promise.all([
      finish(id),
      order(shop.id, id),
    ]);
    expect([withoutOrder.status, withOrder.status].sort()).toEqual(
      withOrder.status === 201 ? [201, 409] : [200, 409],
    );
    const [accept, reject] = await Promise.all([
      review(id),
      review(id, 'reject'),
    ]);
    expect([accept.status, reject.status].sort()).toEqual([200, 409]);
    const decision = accept.status === 200 ? accept.body : reject.body;
    const current = (await detail(id).expect(200)).body;
    expect(current).toMatchObject({
      sessionStatus: 'completed',
      canReview: false,
      resolvedAt: decision.resolvedAt,
      reviewStatus: decision.reviewStatus,
      order:
        withOrder.status === 201
          ? {
              id: withOrder.body.id,
              activeHolds: accept.status === 200 ? [] : ['order_review'],
            }
          : null,
    });
    expect(
      (await tenant().collection('activeVisits').doc(shop.id).get()).exists,
    ).toBe(false);
  });
});
