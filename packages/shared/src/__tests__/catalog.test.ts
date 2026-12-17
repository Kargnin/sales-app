import { describe, expect, it } from 'vitest';
import {
  productSchema,
  productTransitionSchemas,
  referenceLocationSchema,
  shopHistoryEntrySchema,
  shopSchema,
  shopReferenceLocationRevisionSchema,
  shopSubmissionSchema,
  shopTransitionSchemas,
  updateProductCommandSchema,
  updateShopCommandSchema,
  reviewEvidenceSchema,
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
  it('accepts only a submission and reviewed version on Product archive and restore', () => {
    const body = { submissionId: id, expectedVersion: 2 };
    for (const [action, schema] of Object.entries(productTransitionSchemas)) {
      expect(schema.parse(body)).toEqual(body);
      for (const fields of [
        { submissionId: undefined },
        { expectedVersion: 0 },
        { expectedVersion: undefined },
        { action },
        { archivedAt: capturedAt },
        { archivedByUserId: id },
        { tenantId: id },
        { name: 'New name' },
        { sellingPrice: '12' },
      ])
        expect(schema.safeParse({ ...body, ...fields }).success).toBe(false);
    }
    for (const fields of [
      { archivedAt: capturedAt },
      { archivedByUserId: id },
      { taxRate: '18' },
      { stockQuantity: 1 },
    ])
      expect(
        updateProductCommandSchema.safeParse({
          ...body,
          name: 'Soap',
          ...fields,
        }).success,
      ).toBe(false);
  });

  it('requires the submission and current version on every named Shop transition', () => {
    const input = { submissionId: id, expectedVersion: 1 };
    for (const [action, schema] of Object.entries(shopTransitionSchemas)) {
      const body = {
        ...input,
        ...(action === 'reject' && { reason: 'Wrong phone' }),
        ...(action === 'confirm-location' && {
          expectedReferenceLocationRevisionId: id,
        }),
      };
      expect(schema.parse(body)).toEqual(body);
      for (const fields of [
        { submissionId: undefined },
        { expectedVersion: undefined },
        { expectedVersion: 0 },
        { action },
        { approvalStatus: 'approved' },
        { archivedAt: capturedAt },
        { registeredByUserId: id },
        { name: 'New name' },
      ])
        expect(schema.safeParse({ ...body, ...fields }).success).toBe(false);
    }
    expect(shopTransitionSchemas.reject.safeParse(input).success).toBe(false);
    expect(
      shopTransitionSchemas.reject.safeParse({ ...input, reason: ' ' }).success,
    ).toBe(false);
    expect(
      shopTransitionSchemas.reject.parse({
        ...input,
        reason: '  Wrong phone  ',
      }).reason,
    ).toBe('Wrong phone');
  });

  it('only accepts a reviewed revision ID for location confirmation', () => {
    const confirm = shopTransitionSchemas['confirm-location'];
    const command = { submissionId: id, expectedVersion: 1 };
    expect(confirm.safeParse(command).success).toBe(false);
    const body = { ...command, expectedReferenceLocationRevisionId: id };
    for (const fields of [
      { expectedReferenceLocationRevisionId: 'invalid' },
      { trustStatus: 'trusted' },
      { confirmedAt: capturedAt },
      { confirmedByUserId: id },
      { referenceLocation: device },
    ])
      expect(confirm.safeParse({ ...body, ...fields }).success).toBe(false);
  });

  it('validates complete current-device evidence including the fix offset', () => {
    const proposal = { ...device, fixTime: '2026-12-16T14:50:00+05:30' };
    expect(referenceLocationSchema.parse(proposal)).toEqual(proposal);
    for (const fields of [
      { requestedAccuracy: 'balanced' },
      { reportedHorizontalAccuracyM: 0 },
      { reportedHorizontalAccuracyM: null },
      { permissionPrecision: 'unknown' },
      { mockedSignal: undefined },
      { fixTime: '2026-12-16T14:50:00' },
      { fixTime: '2026-02-31T14:50:00Z' },
      { source: 'manual' },
      { trustStatus: 'trusted' },
      { serverReceivedAt: capturedAt },
    ])
      expect(
        referenceLocationSchema.safeParse({ ...proposal, ...fields }).success,
      ).toBe(false);
  });

  it('keeps lifecycle fields out of a valid Shop edit', () => {
    const input = { submissionId: id, expectedVersion: 1, name: 'New name' };
    for (const fields of [
      { status: 'approved' },
      { approvalStatus: 'approved' },
      { action: 'resubmit' },
      { archivedAt: capturedAt, archivedByUserId: id },
    ])
      expect(
        updateShopCommandSchema.safeParse({ ...input, ...fields }).success,
      ).toBe(false);
  });

  it('exposes a current reason only on a rejected submission and keeps the audit history separate', () => {
    const rejected = {
      id,
      tenantId: id,
      version: 2,
      createdAt: capturedAt,
      updatedAt: capturedAt,
      updatedByUserId: id,
      registeredByUserId: id,
      archivedAt: null,
      archivedByUserId: null,
      name: 'Market',
      primaryPhone: '+919876543210',
      addressLine: null,
      approvalStatus: 'rejected',
      rejectionReason: 'Correct the phone number',
      currentReferenceLocationRevisionId: id,
      referenceLocation: {
        id,
        tenantId: id,
        shopId: id,
        proposedByUserId: id,
        revisionNumber: 1,
        source: 'manual',
        latitude: 19,
        longitude: 73,
        serverReceivedAt: capturedAt,
        confirmationStatus: 'pending',
        confirmedAt: null,
        confirmedByUserId: null,
        trustStatus: 'untrusted',
        trustPolicyVersion: 1,
      },
    };
    expect(shopSubmissionSchema.parse(rejected)).toEqual(rejected);
    expect(shopSchema.safeParse(rejected).success).toBe(false);
    for (const fields of [
      { rejectionReason: null },
      { approvalStatus: 'pending_approval' },
      { approvalStatus: 'approved' },
      { archivedAt: capturedAt, archivedByUserId: id },
      { history: [] },
    ]) {
      expect(
        shopSubmissionSchema.safeParse({ ...rejected, ...fields }).success,
      ).toBe(false);
    }
  });

  it('reserves reasons and cancellation counts for rejection history', () => {
    const entry = {
      id,
      actorUserId: id,
      actorName: 'Admin',
      createdAt: capturedAt,
      version: 2,
      eventType: 'rejected',
      reason: 'Incorrect phone',
      cancelledOrderCount: 0,
    };
    expect(shopHistoryEntrySchema.parse(entry)).toEqual(entry);
    for (const fields of [
      { reason: '  ' },
      { reason: null },
      { cancelledOrderCount: -1 },
      { eventType: 'approved' },
      { eventType: 'resubmitted' },
      { primaryPhone: '+919876543210' },
    ])
      expect(
        shopHistoryEntrySchema.safeParse({ ...entry, ...fields }).success,
      ).toBe(false);
  });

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
    expect(
      productSchema.safeParse({ ...product, archivedAt: capturedAt }).success,
    ).toBe(false);
    expect(
      productSchema.safeParse({ ...product, archivedByUserId: id }).success,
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
      { trustStatus: 'untrusted' },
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
    const review = {
      ...evidence,
      photo: { source: 'live_camera', capturedAt },
    };
    expect(reviewEvidenceSchema.parse(review)).toEqual(review);
    expect(reviewEvidenceSchema.safeParse(evidence).success).toBe(false);
    expect(
      reviewEvidenceSchema.safeParse({ ...review, interReadingDistanceM: null })
        .success,
    ).toBe(false);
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
