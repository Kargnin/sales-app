import { z } from 'zod';
import { entityIdSchema, isoDateSchema, versionSchema } from './common.schemas';
import { orderListItemSchema } from './order.schemas';
import { shopReferenceLocationRevisionSchema } from './shop.schemas';
import {
  reviewEvidenceSchema,
  visitListItemSchema,
  visitSchema,
  visitForceCloseCommandSchema,
} from './visit.schemas';

const reason = visitForceCloseCommandSchema.shape.reason.nullable();
export const adminVisitDetailSchema = visitSchema
  .extend({
    ...visitListItemSchema.shape,
    canForceClose: z.boolean(),
    reference: shopReferenceLocationRevisionSchema.nullable(),
    evidence: reviewEvidenceSchema.nullable(),
    policyVersion: versionSchema,
    photoAvailable: z.boolean(),
    order: orderListItemSchema.nullable(),
    resolvedAt: isoDateSchema.nullable(),
    reviewedByUserId: entityIdSchema.nullable(),
    reviewReason: reason,
    forceClosedByUserId: entityIdSchema.nullable(),
    forceCloseReason: reason,
    lateCompletedAt: isoDateSchema.nullable(),
    evidencePurgedAt: isoDateSchema.nullable(),
  })
  .refine(
    ({
      id,
      tenantId,
      shopId,
      referenceLocationRevisionId,
      reference,
      evidence,
      order,
      salesmanId,
    }) =>
      (!reference ||
        (reference.id === referenceLocationRevisionId &&
          reference.tenantId === tenantId &&
          reference.shopId === shopId)) &&
      (!evidence ||
        (evidence.visitId === id &&
          evidence.referenceLocationRevisionId ===
            referenceLocationRevisionId)) &&
      (!order ||
        (order.visitId === id &&
          order.shopId === shopId &&
          order.createdByUserId === salesmanId)),
    'Evidence and Order must belong to this Visit',
  );
export type AdminVisitDetail = z.infer<typeof adminVisitDetailSchema>;
