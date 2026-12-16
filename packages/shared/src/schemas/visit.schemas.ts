import { z } from 'zod';
import {
  entityIdSchema,
  isoDateSchema,
  listQuery,
  dateFilters,
  validDateRange,
  paginationSchema,
  submissionSchema,
  versionSchema,
} from './common.schemas';
import { deviceLocationSchema } from './shop.schemas';

const visitNotes = z.string().max(1000);

export const MAX_VISIT_PHOTO_BYTES = 2 * 1024 * 1024;
export const MAX_VISIT_PHOTO_DIMENSION = 2048;

// Keep one mediaId for retries of the same compressed camera capture.
// Only the acknowledged receipt goes into the Visit command.
export const uploadedVisitPhotoSchema = z
  .object({
    source: z.literal('live_camera'),
    mediaId: entityIdSchema,
    capturedAt: isoDateSchema,
  })
  .strict();
export type UploadedVisitPhoto = z.infer<typeof uploadedVisitPhotoSchema>;

export const visitPhotoUploadSchema = uploadedVisitPhotoSchema.extend({
  shopId: entityIdSchema,
});
export type VisitPhotoUpload = z.infer<typeof visitPhotoUploadSchema>;

const missingPhotoReason = z.enum([
  'permission_denied',
  'camera_unavailable',
  'capture_failed',
  'upload_failed',
]);
export const visitPhotoSchema = z.discriminatedUnion('source', [
  uploadedVisitPhotoSchema,
  z
    .object({ source: z.literal('missing'), reason: missingPhotoReason })
    .strict(),
]);
export type VisitPhoto = z.infer<typeof visitPhotoSchema>;

export const createVisitSchema = z
  .object({
    shopId: entityIdSchema,
    photo: visitPhotoSchema,
    notes: visitNotes.optional(),
  })
  .strict();
export type CreateVisitInput = z.infer<typeof createVisitSchema>;
export const createVisitCommandSchema = createVisitSchema.extend(
  submissionSchema.shape,
);

const reading = deviceLocationSchema.omit({ fixTime: true }).extend({
  fixTimestamp: deviceLocationSchema.shape.fixTime,
  reportedHorizontalAccuracyM:
    deviceLocationSchema.shape.reportedHorizontalAccuracyM.nullable(),
});

// A partial capture is still reviewable. No local URIs, distances, decisions
// or other server-derived metadata may be supplied by the device.
export const visitEvidenceCaptureSchema = z
  .object({
    evidenceCapturedAt: isoDateSchema,
    readings: z.array(reading).max(2),
    photo: visitPhotoSchema,
  })
  .strict();
export type VisitEvidenceCapture = z.infer<typeof visitEvidenceCaptureSchema>;

const reviewReason = z.enum([
  'missing_readings',
  'missing_photo',
  'untrusted_shop',
  'approximate_permission',
  'mocked_location',
  'unknown_mock_signal',
  'insufficient_accuracy',
  'stale_reading',
  'invalid_fix_time',
  'outside_radius',
  'readings_too_close_in_time',
  'inconsistent_readings',
]);

// This projection is restricted to evidence review. Location freshness is
// measured at capture, independent of the upload and server receipt times.
export const visitEvidenceSchema = visitEvidenceCaptureSchema
  .extend({
    visitId: entityIdSchema,
    referenceLocationRevisionId: entityIdSchema,
    serverReceivedAt: isoDateSchema,
    readings: z
      .array(
        reading.extend({
          ageAtCaptureMs: z.number().int(),
          distanceToShopM: z.number().finite().nonnegative(),
        }),
      )
      .max(2),
    interReadingDistanceM: z.number().finite().nonnegative().nullable(),
    policyVersion: versionSchema,
    failureReasons: z.array(reviewReason),
  })
  .refine(
    ({ readings, interReadingDistanceM, evidenceCapturedAt }) =>
      (readings.length === 2) === (interReadingDistanceM !== null) &&
      readings.every(
        ({ ageAtCaptureMs, fixTimestamp }) =>
          ageAtCaptureMs ===
          Date.parse(evidenceCapturedAt) - Date.parse(fixTimestamp),
      ),
    'Inconsistent Visit reading metadata',
  );
export type VisitEvidence = z.infer<typeof visitEvidenceSchema>;

export const visitListItemSchema = z
  .object({
    id: entityIdSchema,
    tenantId: entityIdSchema,
    shopId: entityIdSchema,
    shopName: z.string().min(1).max(160),
    salesmanId: entityIdSchema,
    startedAt: isoDateSchema,
    expiresAt: isoDateSchema,
    sessionStatus: z.enum(['active', 'completed', 'expired', 'force_closed']),
    reviewStatus: z.enum([
      'review_required',
      'auto_verified',
      'admin_accepted',
      'admin_rejected',
    ]),
    notes: visitNotes.nullable(),
  })
  .strict();

export const visitSchema = visitListItemSchema.extend({
  referenceLocationRevisionId: entityIdSchema,
  timeoutMinutes: z.number().int().min(5).max(30),
  endedAt: isoDateSchema.nullable(),
  hadLivePhoto: z.boolean(),
  missingPhotoReason: missingPhotoReason.nullable(),
  readingCount: z.number().int().min(0).max(2),
  failureReasons: z.array(reviewReason),
});
export type Visit = z.infer<typeof visitSchema>;

export const visitQuerySchema = listQuery({
  ...dateFilters,
  shopId: entityIdSchema.optional(),
  shopName: visitListItemSchema.shape.shopName.optional(),
  salesmanId: entityIdSchema.optional(),
  reviewStatus: visitListItemSchema.shape.reviewStatus.optional(),
}).refine(validDateRange, 'Expected from before until');

export const visitListSchema = z
  .object({
    visits: z.array(visitListItemSchema),
    pagination: paginationSchema,
  })
  .strict();
