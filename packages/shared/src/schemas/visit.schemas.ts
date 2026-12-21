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
const visitSessionTimeoutMinutes = z.number().int().min(5).max(30);
export const tenantSettingsSchema = z
  .object({ visitSessionTimeoutMinutes })
  .strict();
export type TenantSettings = z.infer<typeof tenantSettingsSchema>;
export const updateTenantSettingsSchema = tenantSettingsSchema.extend(
  submissionSchema.shape,
);
export type UpdateTenantSettingsInput = z.infer<
  typeof updateTenantSettingsSchema
>;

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
const missingVisitPhotoSchema = z
  .object({ source: z.literal('missing'), reason: missingPhotoReason })
  .strict();
export const visitPhotoSchema = z.discriminatedUnion('source', [
  uploadedVisitPhotoSchema,
  missingVisitPhotoSchema,
]);
export type VisitPhoto = z.infer<typeof visitPhotoSchema>;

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

export const createVisitSchema = visitEvidenceCaptureSchema.extend({
  shopId: entityIdSchema,
  notes: visitNotes.optional(),
});
export type CreateVisitInput = z.infer<typeof createVisitSchema>;
export const createVisitCommandSchema = createVisitSchema.extend(
  submissionSchema.shape,
);
export type CreateVisitCommand = z.infer<typeof createVisitCommandSchema>;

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
  'invalid_capture_time',
  'late_completion',
  'outside_radius',
  'readings_too_close_in_time',
  'inconsistent_readings',
]);

// This projection is restricted to evidence review. Location freshness is
// measured at capture, independent of the upload and server receipt times.
const measuredEvidence = visitEvidenceCaptureSchema.extend({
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
});

function consistentReadings({
  readings,
  interReadingDistanceM,
  evidenceCapturedAt,
}: Omit<z.infer<typeof measuredEvidence>, 'photo'>) {
  return (
    (readings.length === 2) === (interReadingDistanceM !== null) &&
    readings.every(
      ({ ageAtCaptureMs, fixTimestamp }) =>
        ageAtCaptureMs ===
        Date.parse(evidenceCapturedAt) - Date.parse(fixTimestamp),
    )
  );
}
const inconsistentEvidence = 'Inconsistent Visit reading metadata';
export const visitEvidenceSchema = measuredEvidence.refine(
  consistentReadings,
  inconsistentEvidence,
);
export type VisitEvidence = z.infer<typeof visitEvidenceSchema>;

// A review shows the provenance of a photo, never its upload identifier.
export const reviewEvidenceSchema = measuredEvidence
  .extend({
    photo: z.discriminatedUnion('source', [
      uploadedVisitPhotoSchema.omit({ mediaId: true }),
      missingVisitPhotoSchema,
    ]),
  })
  .refine(consistentReadings, inconsistentEvidence);

const visitFields = z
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
      'pending_completion',
      'review_required',
      'auto_verified',
      'admin_accepted',
      'admin_rejected',
    ]),
  })
  .strict();

export const visitListItemSchema = visitFields.extend({
  salesmanName: z.string().min(1),
  canReview: z.boolean(),
});
export type VisitListItem = z.infer<typeof visitListItemSchema>;

export const visitSchema = visitFields.extend({
  notes: visitNotes.nullable(),
  referenceLocationRevisionId: entityIdSchema,
  timeoutMinutes: visitSessionTimeoutMinutes,
  endedAt: isoDateSchema.nullable(),
  hadLivePhoto: z.boolean(),
  missingPhotoReason: missingPhotoReason.nullable(),
  readingCount: z.number().int().min(0).max(2),
  failureReasons: z.array(reviewReason),
});
export type Visit = z.infer<typeof visitSchema>;

// A closed Session may still accept a late finish. The visiting Salesman can
// see that acknowledgement without receiving the Admin's evidence projection.
export const fieldVisitSchema = visitSchema.extend({
  lateCompletedAt: isoDateSchema.nullable(),
  orderId: entityIdSchema.nullable(),
});
export type FieldVisit = z.infer<typeof fieldVisitSchema>;
export const fieldVisitSessionSchema = z
  .object({ serverTime: isoDateSchema, visit: fieldVisitSchema })
  .strict();
export const fieldVisitSessionsQuerySchema = listQuery({
  shopId: entityIdSchema.optional(),
});
export const fieldVisitListItemSchema = visitFields
  .omit({ reviewStatus: true })
  .extend({
    sessionStatus: visitFields.shape.sessionStatus.exclude(['completed']),
  });
export type FieldVisitListItem = z.infer<typeof fieldVisitListItemSchema>;
export const fieldVisitSessionsSchema = z
  .object({
    serverTime: isoDateSchema,
    sessions: z.array(fieldVisitListItemSchema),
    pagination: paginationSchema,
    visitor: visitListItemSchema
      .pick({ salesmanName: true, expiresAt: true })
      .nullable(),
  })
  .strict();
export const visitSubmissionStatusSchema = submissionSchema.extend({
  visitId: entityIdSchema.nullable(),
});

export const visitQuerySchema = listQuery({
  ...dateFilters,
  shopId: entityIdSchema.optional(),
  shopName: visitListItemSchema.shape.shopName.optional(),
  search: z.string().trim().max(160).optional(),
  queue: z.literal('review').optional(),
  salesmanId: entityIdSchema.optional(),
  reviewStatus: visitListItemSchema.shape.reviewStatus.optional(),
})
  .refine(validDateRange, 'Expected from before until')
  .refine(
    ({ shopName, search }) => !shopName || !search,
    'Choose Shop name or search',
  )
  .refine(
    ({ queue, reviewStatus }) =>
      !queue || !reviewStatus || reviewStatus === 'review_required',
    'Conflicting Visit review filters',
  );

export const visitListSchema = z
  .object({
    visits: z.array(visitListItemSchema),
    pagination: paginationSchema,
  })
  .strict();

export const visitForceCloseCommandSchema = submissionSchema.extend({
  reason: z.string().trim().min(1).max(500),
});
export type VisitForceCloseCommand = z.infer<
  typeof visitForceCloseCommandSchema
>;
export const visitForceCloseReceiptSchema = z
  .object({
    visitId: entityIdSchema,
    endedAt: isoDateSchema,
  })
  .strict();
export const visitCompletionReceiptSchema = visitForceCloseReceiptSchema.extend(
  {
    sessionStatus: z.enum(['completed', 'expired', 'force_closed']),
    reviewStatus: z.enum(['review_required', 'auto_verified']),
    lateCompletedAt: isoDateSchema.nullable(),
  },
);
