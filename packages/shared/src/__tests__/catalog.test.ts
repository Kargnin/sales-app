import { describe, expect, it } from 'vitest';
import {
  productSchema,
  shopReferenceLocationRevisionSchema,
  visitEvidenceCaptureSchema,
  visitEvidenceSchema,
} from '../schemas/index';

const id = '550e8400-e29b-41d4-a716-446655440000';
const capturedAt = '2026-12-16T09:20:00.000Z';
const device = {
  source: 'device_current',
  latitude: 19,
  longitude: 73,
  reportedHorizontalAccuracyM: 12,
  requestedAccuracy: 'high',
  mockedSignal: 'not_mocked',
  permissionPrecision: 'precise',
};

describe('Catalog wire contracts', () => {
  it('requires canonical decimal prices and excludes internal .nameKey from responses', () => {
    const product = {
      id,
      tenantId: id,
      version: 1,
      createdAt: capturedAt,
      updatedAt: capturedAt,
      updatedByUserId: id,
      archivedAt: null,
      archivedByUserId: null,
      name: 'Soap',
      sellingPrice: '12.50',
      createdByUserId: id,
    };
    expect(productSchema.parse(product)).toEqual(product);
    expect(
      productSchema.safeParse({ ...product, sellingPrice: '12.5' }).success,
    ).toBe(false);
    expect(
      productSchema.safeParse({ ...product, nameKey: 'soap' }).success,
    ).toBe(false);
  });

  it('rejects inconsistent trust on unconfirmed or low-quality revisions', () => {
    const revision = {
      ...device,
      fixTime: capturedAt,
      id,
      tenantId: id,
      revisionNumber: 1,
      shopId: id,
      proposedByUserId: id,
      serverReceivedAt: capturedAt,
      confirmationStatus: 'confirmed',
      confirmedByUserId: id,
      confirmedAt: capturedAt,
      trustStatus: 'trusted',
      trustPolicyVersion: 1,
    };
    expect(shopReferenceLocationRevisionSchema.parse(revision)).toEqual(
      revision,
    );
    for (const fields of [
      { reportedHorizontalAccuracyM: 31 },
      { confirmationStatus: 'pending' },
      { mockedSignal: 'unknown' },
    ]) {
      expect(
        shopReferenceLocationRevisionSchema.safeParse({
          ...revision,
          ...fields,
        }).success,
      ).toBe(false);
    }
  });

  it('measures reading age at capture, not when the upload reaches the server', () => {
    const capture = {
      evidenceCapturedAt: capturedAt,
      readings: [
        { ...device, fixTimestamp: '2026-12-16T09:19:55.000Z' },
        { ...device, fixTimestamp: capturedAt },
      ],
      photo: { source: 'live_camera', mediaId: id, capturedAt },
    };
    expect(visitEvidenceCaptureSchema.parse(capture)).toEqual(capture);
    const evidence = {
      ...capture,
      visitId: id,
      referenceLocationRevisionId: id,
      policyVersion: 1,
      failureReasons: [],
      readings: capture.readings.map((reading, i) => ({
        ...reading,
        distanceToShopM: 8,
        ageAtCaptureMs: i === 0 ? 5000 : 0,
      })),
      serverReceivedAt: '2026-12-16T09:24:00.000Z',
      interReadingDistanceM: 0,
    };
    expect(visitEvidenceSchema.parse(evidence)).toEqual(evidence);
    expect(
      visitEvidenceSchema.safeParse({
        ...evidence,
        readings: evidence.readings.map((r) => ({
          ...r,
          ageAtCaptureMs: 240000,
        })),
      }).success,
    ).toBe(false);
    expect(visitEvidenceCaptureSchema.safeParse(evidence).success).toBe(false);
    expect(
      visitEvidenceCaptureSchema.safeParse({
        ...capture,
        photo: { source: 'gallery', mediaId: id, capturedAt },
      }).success,
    ).toBe(false);
  });
});
