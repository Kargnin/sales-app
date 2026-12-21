import { z } from 'zod';
import { ShopStatus } from '../types/enums';
import { catalogEntrySchema } from './catalog.schemas';
import {
  entityIdSchema,
  isoDateSchema,
  listQuery,
  paginationSchema,
  submissionSchema,
  versionSchema,
} from './common.schemas';

export const coordinatesSchema = z
  .object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
  })
  .strict();

export const deviceLocationSchema = coordinatesSchema.extend({
  source: z.literal('device_current'),
  requestedAccuracy: z.enum(['high', 'highest']),
  reportedHorizontalAccuracyM: z.number().finite().positive(),
  fixTime: z
    .string()
    .datetime({ offset: true })
    .refine((s) => Number.isFinite(Date.parse(s))),
  permissionPrecision: z.enum(['precise', 'approximate']),
  mockedSignal: z.enum(['not_mocked', 'mocked', 'unknown']),
});

const manual = coordinatesSchema.extend({ source: z.literal('manual') });
const geocoded = coordinatesSchema.extend({ source: z.literal('geocoded') });
export const referenceLocationSchema = z.discriminatedUnion('source', [
  manual,
  geocoded,
  deviceLocationSchema,
]);
export type ReferenceLocationProposal = z.infer<typeof referenceLocationSchema>;

// V1 applies this rule only after an Admin confirms the exact proposal.
// The proposal schema already requires a High or Highest fix.
export function confirmedLocationTrust(proposal: ReferenceLocationProposal) {
  return proposal.source === 'device_current' &&
    proposal.permissionPrecision === 'precise' &&
    proposal.mockedSignal === 'not_mocked' &&
    proposal.reportedHorizontalAccuracyM <= 30
    ? 'trusted'
    : 'untrusted';
}

const addressLineSchema = z
  .string()
  .trim()
  .max(240)
  .regex(/^[^\p{Cc}]*$/u);

export const createShopSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    primaryPhone: z
      .string()
      .regex(
        /^\+[1-9]\d{7,14}$/,
        'Include + and the country code, with 8 to 15 digits in total.',
      ),
    addressLine: addressLineSchema.transform((s) => s || null).nullish(),
    referenceLocation: referenceLocationSchema,
  })
  .strict();
export type CreateShopInput = z.infer<typeof createShopSchema>;
export const createShopCommandSchema = createShopSchema.extend(
  submissionSchema.shape,
);
export type CreateShopCommand = z.infer<typeof createShopCommandSchema>;

const shopEdit = createShopSchema.partial().extend({
  expectedVersion: versionSchema,
});
const hasEdit = ({
  name,
  primaryPhone,
  addressLine,
  referenceLocation,
}: z.infer<typeof shopEdit>) =>
  name !== undefined ||
  primaryPhone !== undefined ||
  addressLine !== undefined ||
  referenceLocation !== undefined;
export const updateShopSchema = shopEdit.refine(hasEdit, 'Provide a shop edit');
export type UpdateShopInput = z.infer<typeof updateShopSchema>;
export const updateShopCommandSchema = shopEdit
  .extend(submissionSchema.shape)
  .refine(hasEdit, 'Provide a shop edit');
export type UpdateShopCommand = z.infer<typeof updateShopCommandSchema>;

const transition = submissionSchema.extend({
  expectedVersion: versionSchema,
});
// The endpoint selects the action. No command accepts a target status.
export const shopTransitionSchemas = {
  approve: transition,
  reject: transition.extend({ reason: z.string().trim().min(1).max(500) }),
  'confirm-location': transition.extend({
    expectedReferenceLocationRevisionId: entityIdSchema,
  }),
  resubmit: transition,
  archive: transition,
  restore: transition,
};
export type ShopTransitionAction = keyof typeof shopTransitionSchemas;
export type ShopTransitionCommand = {
  [Action in ShopTransitionAction]: { action: Action } & z.infer<
    (typeof shopTransitionSchemas)[Action]
  >;
}[ShopTransitionAction];

const revisionFields = {
  id: entityIdSchema,
  shopId: entityIdSchema,
  tenantId: entityIdSchema,
  revisionNumber: versionSchema,
  proposedByUserId: entityIdSchema,
  serverReceivedAt: isoDateSchema,
  confirmationStatus: z.enum(['pending', 'confirmed']),
  confirmedByUserId: entityIdSchema.nullable(),
  confirmedAt: isoDateSchema.nullable(),
  trustStatus: z.enum(['untrusted', 'trusted']),
  trustPolicyVersion: versionSchema,
};

export const shopReferenceLocationRevisionSchema = z
  .discriminatedUnion('source', [
    manual.extend(revisionFields),
    geocoded.extend(revisionFields),
    deviceLocationSchema.extend(revisionFields),
  ])
  .refine((revision) => {
    if (revision.confirmationStatus === 'pending') {
      return (
        revision.confirmedAt === null &&
        revision.confirmedByUserId === null &&
        revision.trustStatus === 'untrusted'
      );
    }
    if (!revision.confirmedAt || !revision.confirmedByUserId) return false;
    return revision.trustStatus === confirmedLocationTrust(revision);
  }, 'Inconsistent location confirmation or trust');
export type ShopReferenceLocationRevision = z.infer<
  typeof shopReferenceLocationRevisionSchema
>;

const shopFields = catalogEntrySchema.extend({
  name: createShopSchema.shape.name,
  primaryPhone: createShopSchema.shape.primaryPhone,
  addressLine: addressLineSchema.min(1).nullable(),
  registeredByUserId: entityIdSchema,
  approvalStatus: z.nativeEnum(ShopStatus),
  currentReferenceLocationRevisionId: entityIdSchema,
  referenceLocation: shopReferenceLocationRevisionSchema,
});
function matchesRevision(shop: z.infer<typeof shopFields>) {
  const revision = shop.referenceLocation;
  return (
    revision.id === shop.currentReferenceLocationRevisionId &&
    revision.shopId === shop.id &&
    revision.tenantId === shop.tenantId
  );
}
const revisionMismatch = 'Reference location does not match this Shop revision';
export const shopSchema = shopFields.refine(matchesRevision, revisionMismatch);
export type Shop = z.infer<typeof shopSchema>;

const shopSearch = z.string().trim().max(160).optional();
const shopStatusFilters = {
  approvalStatus: z.nativeEnum(ShopStatus).optional(),
  includeArchived: z.enum(['true', 'false']).optional(),
};
export const shopQuerySchema = listQuery({
  search: shopSearch,
  sort: z.enum(['name_asc', 'name_desc']).optional(),
  ...shopStatusFilters,
});
export const shopListSchema = z
  .object({
    shops: z.array(shopSchema),
    pagination: paginationSchema,
  })
  .strict();

export const shopMapQuerySchema = z
  .object({
    north: coordinatesSchema.shape.latitude,
    south: coordinatesSchema.shape.latitude,
    east: coordinatesSchema.shape.longitude,
    west: coordinatesSchema.shape.longitude,
    search: shopSearch,
    ...shopStatusFilters,
  })
  .strict()
  .refine(({ north, south }) => north > south, 'Invalid latitude range')
  // A west bound greater than east crosses the international date line.
  .refine(
    ({ west, east }) => west !== east && west - east < 360,
    'Invalid longitude range',
  );
export type ShopMapQuery = z.infer<typeof shopMapQuerySchema>;

export const shopMapItemSchema = shopFields
  .pick({
    id: true,
    name: true,
    addressLine: true,
    approvalStatus: true,
    archivedAt: true,
  })
  .extend({ referenceLocation: coordinatesSchema });
export type ShopMapItem = z.infer<typeof shopMapItemSchema>;

export const SHOP_MAP_LIMIT = 50;
export const shopMapSchema = z
  .object({
    shops: z.array(shopMapItemSchema).max(SHOP_MAP_LIMIT),
    hasMore: z.boolean(),
  })
  .strict();
export type ShopMap = z.infer<typeof shopMapSchema>;

const historyEntry = z
  .object({
    id: entityIdSchema,
    version: versionSchema,
    actorUserId: entityIdSchema,
    actorName: z.string().min(1),
    createdAt: isoDateSchema,
  })
  .strict();
const rejectionReason = shopTransitionSchemas.reject.shape.reason;
// Only the registering Salesman sees this projection. Prior reasons stay
// in the Admin's audit history after the Shop returns to pending approval.
export const shopSubmissionSchema = shopFields
  .extend({
    archivedAt: z.null(),
    archivedByUserId: z.null(),
    rejectionReason: rejectionReason.nullable(),
  })
  .refine(matchesRevision, revisionMismatch)
  .refine(
    (shop) =>
      (shop.approvalStatus === 'rejected') === (shop.rejectionReason !== null),
    'Only a rejected submission has a current rejection reason',
  );
export type ShopSubmission = z.infer<typeof shopSubmissionSchema>;
export const shopSubmissionListSchema = shopListSchema.extend({
  shops: z.array(shopSubmissionSchema),
});

export const shopHistoryEntrySchema = z.discriminatedUnion('eventType', [
  historyEntry.extend({
    eventType: z.enum([
      'pending_approval',
      'approved',
      'resubmitted',
      'edited',
      'location_confirmed',
      'archived',
      'restored',
    ]),
    reason: z.null(),
  }),
  historyEntry.extend({
    eventType: z.literal('rejected'),
    reason: rejectionReason,
    cancelledOrderCount: z.number().int().nonnegative(),
  }),
]);
export type ShopHistoryEntry = z.infer<typeof shopHistoryEntrySchema>;

export const shopReviewSchema = z
  .object({
    shop: shopSchema,
    registeredByName: z.string().min(1),
    lastRejectionReason: rejectionReason.nullable(),
    history: z.array(shopHistoryEntrySchema).max(100),
    pagination: paginationSchema,
  })
  .strict();
export type ShopReview = z.infer<typeof shopReviewSchema>;
