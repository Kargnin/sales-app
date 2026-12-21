import { randomUUID } from 'node:crypto';
import type {
  ShopReferenceLocationRevision,
  VisitEvidenceCapture,
} from '@sales-app/shared';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { tenantRef } from '../db/schema.js';
import { retentionJobs, retentionKey } from '../services/retention.js';
import { evaluateVisitEvidence } from '../services/visit-evidence.service.js';
import {
  purgeVisitEvidence,
  visitEvidencePurgeAfter,
} from '../services/visit-photo.service.js';
import {
  registerAdmin,
  registerSalesman,
  shopInput,
} from './helpers/fixtures.js';
import { app } from './helpers/http.js';
import { prepareTrustedVisit } from './helpers/visit-evidence.js';

const capturedAt = '2026-01-02T11:01:00.000Z';
const receivedAt = '2026-01-02T11:05:00.000Z';
const device = {
  source: 'device_current',
  latitude: 0,
  longitude: 0,
  requestedAccuracy: 'high',
  reportedHorizontalAccuracyM: 30,
  permissionPrecision: 'precise',
  mockedSignal: 'not_mocked',
} as const;
const reference: ShopReferenceLocationRevision = {
  ...device,
  id: randomUUID(),
  tenantId: randomUUID(),
  shopId: randomUUID(),
  proposedByUserId: randomUUID(),
  revisionNumber: 2,
  serverReceivedAt: '2026-01-01T09:00:02.000Z',
  fixTime: '2026-01-01T09:00:01.000Z',
  confirmationStatus: 'confirmed',
  confirmedByUserId: randomUUID(),
  confirmedAt: '2026-01-01T09:05:00.000Z',
  trustStatus: 'trusted',
  trustPolicyVersion: 1,
};
const first = { ...device, fixTimestamp: '2026-01-02T11:00:00.000Z' };
const second = {
  ...device,
  requestedAccuracy: 'highest',
  fixTimestamp: '2026-01-02T16:30:03.000+05:30',
} as const;
const photo = {
  source: 'live_camera',
  mediaId: randomUUID(),
  capturedAt,
} as const;
const capture: VisitEvidenceCapture = {
  evidenceCapturedAt: capturedAt,
  readings: [first, second],
  photo,
};

describe('Visit evidence policy', () => {
  const visitId = randomUUID();
  const evaluate = (changes: Partial<VisitEvidenceCapture>) =>
    evaluateVisitEvidence(
      visitId,
      reference,
      { ...capture, ...changes },
      receivedAt,
    );

  it('includes both 50 m limits, 30 m accuracy, 60 s age and 3 s spacing despite slow upload', () => {
    const fiftyMetresNorth = (50 * 180) / 6_371_000 / Math.PI;
    const evidence = evaluate({
      readings: [first, { ...second, latitude: fiftyMetresNorth }],
    });
    expect(evidence).toMatchObject({
      visitId,
      referenceLocationRevisionId: reference.id,
      policyVersion: 1,
      evidenceCapturedAt: capturedAt,
      serverReceivedAt: receivedAt,
      readings: [
        { ...first, ageAtCaptureMs: 60_000, distanceToShopM: 0 },
        {
          ...second,
          latitude: fiftyMetresNorth,
          ageAtCaptureMs: 57_000,
          distanceToShopM: 50,
        },
      ],
      interReadingDistanceM: 50,
      photo,
      failureReasons: [],
    });
  });

  it('checks each fix independently and records each reason once', () => {
    const evidence = evaluate({
      readings: [
        {
          ...first,
          fixTimestamp: '2026-01-02T10:59:59.999Z',
          permissionPrecision: 'approximate',
          mockedSignal: 'unknown',
          reportedHorizontalAccuracyM: null,
        },
        {
          ...second,
          fixTimestamp: '2026-01-02T11:01:00.001Z',
          mockedSignal: 'mocked',
          reportedHorizontalAccuracyM: 30.01,
        },
      ],
    });
    expect(evidence.failureReasons.sort()).toEqual([
      'approximate_permission',
      'insufficient_accuracy',
      'invalid_fix_time',
      'mocked_location',
      'stale_reading',
      'unknown_mock_signal',
    ]);
    expect(evidence.readings.map((r) => r.ageAtCaptureMs)).toEqual([
      60_001, -1,
    ]);
  });

  it('distinguishes poor consistency from exceeding the Shop radius without rounding', () => {
    const pair = evaluate({
      readings: [
        { ...first, latitude: 0.00023 },
        {
          ...second,
          latitude: -0.00023,
          fixTimestamp: '2026-01-02T11:00:02.999Z',
        },
      ],
    });
    expect(pair.failureReasons).toEqual([
      'readings_too_close_in_time',
      'inconsistent_readings',
    ]);
    const distant = evaluate({
      readings: [
        { ...first, latitude: 0.00045 },
        { ...second, latitude: 0.00044 },
      ],
    });
    expect(distant.failureReasons).toEqual(['outside_radius']);
  });

  it('retains a partial capture and missing photo reason against an unconfirmed Shop', () => {
    const evidence = evaluateVisitEvidence(
      visitId,
      {
        ...reference,
        confirmationStatus: 'pending',
        confirmedByUserId: null,
        confirmedAt: null,
        trustStatus: 'untrusted',
      },
      {
        ...capture,
        readings: [first],
        photo: { source: 'missing', reason: 'camera_unavailable' },
      },
      receivedAt,
    );
    expect(evidence).toMatchObject({
      failureReasons: ['missing_readings', 'missing_photo', 'untrusted_shop'],
      photo: { source: 'missing', reason: 'camera_unavailable' },
      readings: [{ ...first, ageAtCaptureMs: 60_000, distanceToShopM: 0 }],
      interReadingDistanceM: null,
    });
  });

  it('flags impossible or stale camera times without dropping valid location measurements', () => {
    const future = evaluateVisitEvidence(
      visitId,
      reference,
      capture,
      first.fixTimestamp,
    );
    const afterCapture = evaluate({
      photo: { ...photo, capturedAt: receivedAt },
    });
    const tooOld = evaluate({
      photo: { ...photo, capturedAt: '2026-01-02T10:59:59.999Z' },
    });
    for (const evidence of [future, afterCapture, tooOld]) {
      expect(evidence.failureReasons).toEqual(['invalid_capture_time']);
      expect(evidence.readings).toHaveLength(2);
    }
  });
});

it('verifies attached evidence on completion, keeps the original Shop revision and purges raw evidence at the anniversary', async () => {
  const admin = await registerAdmin();
  const salesman = await registerSalesman(admin);
  const { tenantId } = admin;
  const { shop, start, upload, receipt, capturedAt } =
    await prepareTrustedVisit(admin, salesman);
  expect(shop.referenceLocation.trustStatus).toBe('trusted');

  // A client-declared receipt alone cannot qualify the Visit.
  await start().expect(404);
  await upload().expect(200, receipt);
  const startId = randomUUID();
  const { body: visit } = await start(startId).expect(201);
  await start(startId).expect(201, visit);
  expect(visit).toMatchObject({
    reviewStatus: 'pending_completion',
    hadLivePhoto: true,
    readingCount: 2,
    failureReasons: [],
  });
  const id = visit.id;
  const path = '/api/visits/' + id;
  const job = retentionJobs.doc(retentionKey({ kind: 'visit', tenantId, id }));
  expect((await job.get()).exists).toBe(false);
  const submissionId = randomUUID();
  const finish = () =>
    request(app)
      .post(path + '/complete')
      .set('Cookie', salesman.cookie)
      .send({ submissionId });
  const { body: result } = await finish().expect(200);
  expect(result).toMatchObject({
    sessionStatus: 'completed',
    reviewStatus: 'auto_verified',
  });
  await finish().expect(200, result);
  // A new Session at the same Shop cannot reuse the attached receipt.
  await start().expect(409);
  const due = visitEvidencePurgeAfter(result.endedAt);
  expect((await job.get()).get('dueAt')).toBe(due);
  const ref = tenantRef(tenantId).collection('visits').doc(id);
  expect((await ref.get()).data()).toMatchObject({
    resolvedAt: result.endedAt,
    purgeAfter: due,
  });

  await request(app)
    .patch('/api/shops/' + shop.id)
    .set('Cookie', admin.cookie)
    .send({
      submissionId: randomUUID(),
      expectedVersion: shop.version,
      referenceLocation: shopInput.referenceLocation,
    })
    .expect(200);
  const detail = () => request(app).get(path).set('Cookie', admin.cookie);
  const review = (await detail().expect(200)).body;
  expect(review).toMatchObject({
    reference: shop.referenceLocation,
    photoDimensions: { width: 80, height: 60 },
    evidence: {
      visitId: id,
      photo: { source: receipt.source, capturedAt: receipt.capturedAt },
      referenceLocationRevisionId: shop.referenceLocation.id,
      evidenceCapturedAt: capturedAt,
      serverReceivedAt: visit.startedAt,
      readings: [{ ageAtCaptureMs: 60_000 }, { ageAtCaptureMs: 57_000 }],
    },
  });
  expect(review.evidence.photo).not.toHaveProperty('mediaId');
  await purgeVisitEvidence(tenantId, id, due, false);
  const summary = (await ref.get()).data();
  expect(summary).toMatchObject({
    reviewStatus: 'auto_verified',
    evidencePurgedAt: due,
    hadLivePhoto: true,
    readingCount: 2,
  });
  expect(JSON.stringify(summary)).not.toMatch(
    /latitude|longitude|fixTimestamp|mediaId/,
  );
  expect((await detail().expect(200)).body).toMatchObject({
    evidence: null,
    reference: null,
    photoDimensions: null,
  });
  await request(app)
    .get(path + '/photo')
    .set('Cookie', admin.cookie)
    .expect(404);
});
