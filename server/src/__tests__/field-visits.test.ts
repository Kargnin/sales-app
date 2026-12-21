import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  fieldVisitSessionsSchema,
  fieldVisitSessionSchema,
  visitListSchema,
} from '@sales-app/shared';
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

describe('Connected Salesman Visit Sessions', () => {
  let admin: Actor, seller: Actor, peer: Actor, outsider: Actor;
  beforeAll(async () => {
    admin = await registerAdmin();
    seller = await registerSalesman(admin);
    peer = await registerSalesman(admin);
    outsider = await registerSalesman(await registerAdmin());
  });

  const sessions = '/api/visits/sessions';
  const read = (path: string, who = seller, query: object = {}) =>
    request(app).get(path).set('Cookie', who.cookie).query(query);
  const atShop = (shopId: string, who = seller) =>
    read(sessions, who, { shopId });
  const detail = (id: string, who = seller) => read(sessions + '/' + id, who);
  const receipt = (id: string, who = seller) =>
    read('/api/visits/submissions/' + id, who);
  const post = (path: string, who: Actor, input: object) =>
    request(app)
      .post('/api/visits' + path)
      .set('Cookie', who.cookie)
      .send({ submissionId: randomUUID(), ...input });
  const start = (shopId: string, who = seller) =>
    post('', who, {
      ...missingEvidence,
      photo: { source: 'missing', reason: 'upload_failed' },
      notes: 'Visible only on my session',
      shopId,
    });
  const finish = (id: string, submissionId = randomUUID()) =>
    post('/' + id + '/complete', seller, { submissionId });

  it('pages my complete history separately from unfinished work and the Admin queue', async () => {
    const { id: shopId } = await createShop(admin);
    const first = (await start(shopId).expect(201)).body;
    await post('/' + first.id + '/force-close', admin, {
      reason: 'Private Admin instructions',
    }).expect(200);
    const late = (await finish(first.id).expect(200)).body;
    const second = (await start(shopId).expect(201)).body;
    await finish(second.id).expect(200);
    await start(shopId, peer).expect(201);
    const filters = { shopId, limit: 1 };
    const history = (actor: Actor, params: object = {}) =>
      read('/api/visits', actor, { ...filters, ...params });
    const page = visitListSchema.parse(
      (await history(seller).expect(200)).body,
    );
    expect(page.pagination.totalCount).toBe(2);
    expect(page.visits).toMatchObject([
      {
        id: second.id,
        sessionStatus: 'completed',
        reviewStatus: 'review_required',
        canReview: false,
        lateCompletedAt: null,
      },
    ]);
    const cursor = page.pagination.nextCursor;
    const next = await history(seller, { cursor }).expect(200);
    expect(next.body.visits).toMatchObject([
      {
        id: first.id,
        sessionStatus: 'force_closed',
        lateCompletedAt: late.lateCompletedAt,
      },
    ]);
    expect(next.text).not.toMatch(
      /Private|notes|photo|evidence|latitude|referenceLocation/i,
    );
    expect((await atShop(shopId).expect(200)).body.sessions).toEqual([]);
    expect((await history(outsider).expect(200)).body.visits).toEqual([]);
    await history(peer, { cursor }).expect(400);
    await history(peer, { salesmanId: seller.id }).expect(403);
    await history(seller, { queue: 'review' }).expect(403);
    await detail(first.id, peer).expect(404);
  });

  it('pages my unfinished work across Shops and reveals only the current visitor to peers', async () => {
    const first = (await start((await createShop(admin)).id).expect(201)).body;
    const { id: shopId } = await createShop(admin);
    const second = (await start(shopId).expect(201)).body;
    const page = fieldVisitSessionsSchema.parse(
      (await read(sessions, seller, { limit: 1 }).expect(200)).body,
    );
    expect(page.sessions).toMatchObject([
      {
        id: second.id,
        sessionStatus: 'active',
      },
    ]);
    expect(page.sessions[0]).not.toHaveProperty('notes');
    expect((await detail(second.id).expect(200)).body.visit).toMatchObject({
      missingPhotoReason: 'upload_failed',
      notes: 'Visible only on my session',
    });
    expect(page.pagination.totalCount).toBe(2);
    expect(page.visitor).toBeNull();
    const next = { limit: 1, cursor: page.pagination.nextCursor };
    expect(
      (await read(sessions, seller, next).expect(200)).body.sessions,
    ).toMatchObject([{ id: first.id }]);
    await read(sessions, peer, next).expect(400);
    await read(sessions, seller, { ...next, shopId }).expect(400);
    await read(sessions, peer, { salesmanId: seller.id }).expect(400);
    await read(sessions, admin).expect(403);
    await request(app).get(sessions).expect(401);
    await atShop(shopId, outsider).expect(404);
    await atShop((await createShop(seller)).id, peer).expect(404);
    const busy = (await atShop(shopId, peer).expect(200)).body;
    expect(busy.sessions).toEqual([]);
    expect(busy.visitor).toEqual({
      salesmanName: seller.email.split('@')[0],
      expiresAt: second.expiresAt,
    });
    await start(shopId, peer).expect(409);
    await finish(second.id).expect(200);
    expect((await atShop(shopId).expect(200)).body.sessions).toEqual([]);
    expect((await atShop(shopId, peer).expect(200)).body.visitor).toBeNull();
    await finish(first.id).expect(200);
  });

  it('recovers only my own start receipt and current outcome after interrupted acknowledgements', async () => {
    const trusted = await prepareTrustedVisit(admin, seller);
    const submissionId = randomUUID();
    const absent = { submissionId, visitId: null };
    await receipt(submissionId).expect(200, absent);
    await trusted.upload().expect(200);
    const { body: visit } = await trusted.start(submissionId).expect(201);
    await receipt(submissionId).expect(200, {
      submissionId,
      visitId: visit.id,
    });
    for (const other of [peer, outsider]) {
      await receipt(submissionId, other).expect(200, absent);
      await detail(visit.id, other).expect(404);
    }
    await receipt(submissionId, admin).expect(403);
    await detail(visit.id, admin).expect(403);
    const active = await detail(visit.id)
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(fieldVisitSessionSchema.parse(active.body).visit).toEqual({
      ...visit,
      resolvedAt: null,
      lateCompletedAt: null,
      orderId: null,
    });
    expect(active.text).not.toMatch(
      /evidence|latitude|mediaId|photoId|reference":/i,
    );
    expect(active.body.serverTime >= visit.startedAt).toBe(true);
    await post('', seller, {
      ...missingEvidence,
      submissionId,
      shopId: visit.shopId,
    }).expect(409);
    await trusted.start(submissionId).expect(201, visit);
    const finishId = randomUUID();
    const { body: completed } = await finish(visit.id, finishId).expect(200);
    await receipt(finishId).expect(200, {
      submissionId: finishId,
      visitId: null,
    });
    expect((await detail(visit.id).expect(200)).body.visit).toMatchObject({
      reviewStatus: 'auto_verified',
      sessionStatus: 'completed',
      endedAt: completed.endedAt,
      resolvedAt: completed.endedAt,
    });
    expect((await atShop(visit.shopId).expect(200)).body.sessions).toEqual([]);
    await finish(visit.id, finishId).expect(200, completed);
    const replay = await trusted.start(submissionId).expect(201);
    expect(replay.body).toMatchObject({
      id: visit.id,
      sessionStatus: 'completed',
    });
    expect(
      (await atShop(visit.shopId, peer).expect(200)).body.visitor,
    ).toBeNull();
  });

  it('preserves failed readings and links the one held Order on a retried finish', async () => {
    const {
      shop,
      upload,
      receipt: photo,
      capturedAt,
    } = await prepareTrustedVisit(admin, seller);
    await upload().expect(200);
    const { latitude, longitude } = shop.referenceLocation;
    const fix = {
      source: 'device_current',
      requestedAccuracy: 'high',
      latitude,
      longitude,
      reportedHorizontalAccuracyM: 31,
      permissionPrecision: 'approximate',
      mockedSignal: 'mocked',
    };
    const readings = [
      { ...fix, fixTimestamp: photo.capturedAt },
      { ...fix, latitude: latitude + 0.001, fixTimestamp: capturedAt },
    ];
    const { body: visit } = await post('', seller, {
      shopId: shop.id,
      readings,
      photo,
      evidenceCapturedAt: capturedAt,
    }).expect(201);
    const failureReasons = [
      'approximate_permission',
      'mocked_location',
      'insufficient_accuracy',
      'outside_radius',
      'inconsistent_readings',
    ];
    expect(visit).toMatchObject({
      reviewStatus: 'review_required',
      failureReasons,
    });
    const input = {
      ...orderBody(shop.id, (await createProduct(admin)).id),
      intakeMethod: 'in_person',
      visitId: visit.id,
    };
    const order = () =>
      request(app).post('/api/orders').set('Cookie', seller.cookie).send(input);
    const { body: placed } = await order().expect(201);
    expect(placed.activeHolds).toEqual(['visit_review']);
    await order().expect(201, placed);
    await finish(visit.id).expect(409);
    expect((await atShop(shop.id).expect(200)).body.sessions).toEqual([]);
    expect((await detail(visit.id).expect(200)).body.visit).toMatchObject({
      sessionStatus: 'completed',
      reviewStatus: 'review_required',
      orderId: placed.id,
    });
    const review = await read('/api/visits/' + visit.id, admin).expect(200);
    expect(review.body).toMatchObject({
      canReview: true,
      order: { id: placed.id, activeHolds: ['visit_review'] },
      evidence: {
        failureReasons,
        readings: [
          { ...readings[0], ageAtCaptureMs: 60_000, distanceToShopM: 0 },
          { ...readings[1], ageAtCaptureMs: 0 },
        ],
      },
    });
    expect(review.body.evidence.interReadingDistanceM).toBeGreaterThan(50);
  });

  it('denies session recovery, receipt reads and retries after access revocation', async () => {
    const manager = await registerAdmin();
    const user = await registerSalesman(manager);
    const shop = await createShop(manager);
    const input = {
      ...missingEvidence,
      submissionId: randomUUID(),
      shopId: shop.id,
    };
    const { body: visit } = await post('', user, input).expect(201);
    await request(app)
      .patch('/api/users/' + user.id)
      .set('Cookie', manager.cookie)
      .send({ submissionId: randomUUID(), status: 'inactive' })
      .expect(200);
    await atShop(shop.id, user).expect(401);
    await detail(visit.id, user).expect(401);
    await receipt(input.submissionId, user).expect(401);
    await post('', user, input).expect(401);
    await post('/' + visit.id + '/complete', user, {}).expect(401);
  });

  it.each(['expired', 'force_closed'])(
    'retains a Session marked %s for a single late finish without releasing a newer visitor',
    async (sessionStatus) => {
      const trusted = await prepareTrustedVisit(admin, seller);
      await trusted.upload().expect(200);
      const { body: visit } = await trusted.start().expect(201);
      const { id, shopId, expiresAt } = visit;
      let endedAt = expiresAt;
      try {
        if (sessionStatus === 'expired') {
          vi.useFakeTimers({ toFake: ['Date'] });
          vi.setSystemTime(Date.parse(expiresAt) - 1);
          expect((await detail(id).expect(200)).body.visit.sessionStatus).toBe(
            'active',
          );
          vi.setSystemTime(Date.parse(expiresAt));
        } else {
          const closed = await post('/' + id + '/force-close', admin, {
            reason: 'Private Admin reason',
          }).expect(200);
          endedAt = closed.body.endedAt;
        }
        const mine = await atShop(shopId).expect(200);
        expect(mine.body.sessions).toMatchObject([{ id, sessionStatus }]);
        expect(
          (await read('/api/visits', seller, { shopId }).expect(200)).body
            .visits,
        ).toMatchObject([{ id, sessionStatus, lateCompletedAt: null }]);
        expect((await detail(id).expect(200)).body.visit).toMatchObject({
          sessionStatus,
          endedAt,
          lateCompletedAt: null,
        });
        expect(mine.text).not.toContain('Private Admin reason');
        expect(
          (await atShop(shopId, peer).expect(200)).body.visitor,
        ).toBeNull();
        const successor = (await start(shopId, peer).expect(201)).body;
        const submissionId = randomUUID();
        const { body: result } = await finish(id, submissionId).expect(200);
        expect(result).toMatchObject({
          sessionStatus,
          endedAt,
          reviewStatus: 'review_required',
          lateCompletedAt: expect.any(String),
        });
        await finish(id, submissionId).expect(200, result);
        await finish(id).expect(409);
        const current = (await atShop(shopId).expect(200)).body;
        expect(current.sessions).toEqual([]);
        expect(current.visitor).toEqual({
          salesmanName: peer.email.split('@')[0],
          expiresAt: successor.expiresAt,
        });
        expect((await detail(id).expect(200)).body.visit).toMatchObject({
          sessionStatus,
          lateCompletedAt: result.lateCompletedAt,
          failureReasons: ['late_completion'],
        });
        await post('/' + id + '/review', admin, {
          decision: 'accept',
          reason: 'Confirmed',
        }).expect(200);
        expect((await detail(id).expect(200)).body.visit.reviewStatus).toBe(
          'admin_accepted',
        );
        expect((await atShop(shopId).expect(200)).body.sessions).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    },
  );
});
