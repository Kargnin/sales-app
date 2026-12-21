import { z } from 'zod';
import { memberSchema } from './auth.schemas';
import { fieldVisitSchema, visitSchema } from './visit.schemas';
import {
  entityIdSchema,
  isoDateSchema,
  moneySchema,
  listQuery,
  dateFilters,
  validDateRange,
  paginationSchema,
  submissionIdSchema,
  submissionSchema,
  versionSchema,
} from './common.schemas';
import {
  adminPaymentSchema,
  balanceSchema,
  fieldPaymentSchema,
  paymentCorrectionSchema,
  refundSchema,
} from './payment.schemas';

const quantity = z.number().int().positive().max(2147483647);
const intakeMethod = z.enum(['in_person', 'phone']);
const fulfilmentStage = z.enum([
  'not_started',
  'preparing',
  'ready_for_dispatch',
  'dispatched',
  'delivered',
]);
export type FulfilmentStage = z.infer<typeof fulfilmentStage>;

const orderHold = z.enum(['visit_review', 'order_review', 'cancellation']);
export type OrderHold = z.infer<typeof orderHold>;
const cancellationRequest = z
  .enum(['pending', 'approved', 'rejected', 'superseded'])
  .nullable();

const transition = submissionSchema.extend({ expectedVersion: versionSchema });
const reason = z.string().trim().min(1).max(500);
const decision = transition.extend({ reason });
export const orderTransitionSchemas = {
  'start-preparing': transition,
  'ready-for-dispatch': transition,
  dispatch: transition,
  deliver: transition,
  'correct-fulfilment': decision.extend({
    expectedStage: fulfilmentStage,
    targetStage: fulfilmentStage,
    confirmed: z.literal(true),
  }),
  cancel: decision,
  'release-for-fulfilment': decision,
  'approve-cancellation': decision,
  'reject-cancellation': decision,
};
export type OrderTransitionAction = keyof typeof orderTransitionSchemas;
export const orderTransitionActionSchema = z
  .object(orderTransitionSchemas)
  .keyof();
export type OrderTransitionCommand = {
  [K in OrderTransitionAction]: { action: K } & z.infer<
    (typeof orderTransitionSchemas)[K]
  >;
}[OrderTransitionAction];

export const visitReviewCommandSchema = submissionSchema.extend({
  decision: z.enum(['accept', 'reject']),
  reason,
});
export type VisitReviewCommand = z.infer<typeof visitReviewCommandSchema>;

const draftItem = z.object({ productId: entityIdSchema, quantity }).strict();
export const orderItemInputSchema = draftItem.extend({
  expectedProductVersion: versionSchema,
});

// A submitted Order is priced in one bounded Firestore transaction.
export const MAX_ORDER_LINES = 100;

function orderLines<T extends typeof draftItem | typeof orderItemInputSchema>(
  item: T,
) {
  return z
    .array(item)
    .min(1)
    .max(MAX_ORDER_LINES)
    .refine(
      (items) =>
        new Set(items.map((item) => item.productId.toLowerCase())).size ===
        items.length,
      'Each product must appear only once',
    );
}

// Only identifiers and quantities belong in saved work. A draft is never proof of submission.
export const orderDraftSchema = z
  .object({
    shopId: entityIdSchema,
    intakeMethod,
    items: orderLines(draftItem),
  })
  .strict();
export type OrderDraft = z.infer<typeof orderDraftSchema>;

export const createOrderSchema = orderDraftSchema
  .extend({
    submissionId: submissionIdSchema,
    visitId: entityIdSchema.optional(),
    items: orderLines(orderItemInputSchema),
  })
  .refine(
    ({ intakeMethod, visitId }) => !visitId || intakeMethod === 'in_person',
    {
      path: ['visitId'],
      message: 'A phone order cannot complete a visit',
    },
  );
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

const summaryItem = z
  .object({
    productNameSnapshot: z.string().min(1),
    quantity,
    unitSellingPrice: moneySchema,
    subtotal: moneySchema,
  })
  .strict();
export const orderItemSchema = summaryItem.extend({
  productId: entityIdSchema,
});
export type OrderItem = z.infer<typeof orderItemSchema>;

// A price check has no receipt or Order identity. Versions bind a later
// explicit submission to the Product snapshots the user reviewed.
export const orderPreviewSchema = orderDraftSchema.extend({
  shopName: z.string().min(1),
  totalAmount: moneySchema,
  items: orderLines(
    orderItemSchema.extend({ expectedProductVersion: versionSchema }),
  ),
});
export type OrderPreview = z.infer<typeof orderPreviewSchema>;
export const orderSubmissionStatusSchema = submissionSchema.extend({
  orderId: entityIdSchema.nullable(),
});
export type OrderSubmissionStatus = z.infer<typeof orderSubmissionStatusSchema>;

const tracking = balanceSchema.extend({
  shopName: z.string().min(1),
  createdAt: isoDateSchema,
  cancellationWindowExpiresAt: isoDateSchema,
  fulfilmentStage,
  cancellationRequest,
});

// Explicit Retailer allowlist. Never extend the private document or detail shape here.
export const orderSummarySchema = tracking.extend({
  cancellationAction: z.enum(['cancel', 'request']).nullable(),
  businessName: z.string().min(1),
  disclaimer: z.literal('Not a tax invoice'),
  items: z.array(summaryItem).min(1),
});
export type OrderSummary = z.infer<typeof orderSummarySchema>;

export const orderQuerySchema = listQuery({
  ...dateFilters,
  shopId: entityIdSchema.optional(),
  search: z.string().trim().max(160).optional(),
  status: z
    .union([
      fulfilmentStage,
      balanceSchema.shape.paymentStatus,
      balanceSchema.shape.refundStatus.unwrap(),
      orderHold,
      z.literal('cancelled'),
      z.literal('pending_collection'),
    ])
    .optional(),
}).refine(validDateRange, 'Expected from before until');

// Only these statuses identify Cancelled Orders with money collected.
export function isTeamRefundFilter(
  status: z.input<typeof orderQuerySchema>['status'],
) {
  return (
    status === 'due' || status === 'partially_refunded' || status === 'refunded'
  );
}

export const orderListItemSchema = tracking.extend({
  activeHolds: z.array(orderHold),
  shopId: entityIdSchema,
  createdByUserId: entityIdSchema,
  intakeMethod,
  visitId: entityIdSchema.nullable(),
  version: versionSchema,
});
export type OrderListItem = z.infer<typeof orderListItemSchema>;
export const orderTransitionReceiptSchema = orderListItemSchema.extend(
  submissionSchema.shape,
);
export const visitReviewReceiptSchema = z
  .object({
    visitId: entityIdSchema,
    reviewStatus: z.enum(['admin_accepted', 'admin_rejected']),
    resolvedAt: isoDateSchema,
    orders: z.array(orderListItemSchema),
  })
  .strict();
export const orderListSchema = z
  .object({
    orders: z.array(orderListItemSchema),
    pagination: paginationSchema,
  })
  .strict();

export const orderSchema = orderListItemSchema.extend({
  businessName: orderSummarySchema.shape.businessName,
  items: z.array(orderItemSchema).min(1),
});
export type Order = z.infer<typeof orderSchema>;

const shareUrl = z
  .string()
  .url()
  .regex(/^https?:\/\/[^/?#]+\/order#[\w-]{43}$/);
export const orderReceiptSchema = orderSchema.extend({
  submissionId: submissionIdSchema,
  shareUrl: shareUrl.nullable(), // A retry can outlive the link.
});
export type OrderReceipt = z.infer<typeof orderReceiptSchema>;

const fieldHistoryEntry = z
  .object({
    version: versionSchema,
    eventType: z.enum([
      'submitted',
      'fulfilment_advanced',
      'fulfilment_corrected',
      'admin_cancelled',
      'retailer_cancelled',
      'shop_rejected',
      'cancellation_requested',
      'cancellation_approved',
      'cancellation_rejected',
      'visit_accepted',
      'visit_rejected',
      'order_released',
    ]),
    createdAt: isoDateSchema,
    fulfilmentStage,
    supersedesVersion: versionSchema.nullable(),
    activeHolds: z.array(orderHold),
  })
  .strict();
export const orderHistoryEntrySchema = fieldHistoryEntry.extend({
  actorUserId: entityIdSchema.nullable(),
  reason: reason.nullable(),
});
export type OrderHistoryEntry = z.infer<typeof orderHistoryEntrySchema>;

const detail = orderSchema.extend({
  shareUrl: shareUrl.nullable(), // No active link, or actor cannot share.
});
const recorder = { recordedByName: memberSchema.shape.username };
export const adminOrderDetailSchema = detail.extend({
  creatorName: memberSchema.shape.username,
  creatorRole: memberSchema.shape.role,
  visit: visitSchema
    .pick({
      startedAt: true,
      reviewStatus: true,
      failureReasons: true,
      hadLivePhoto: true,
      missingPhotoReason: true,
    })
    .nullable(),
  refunds: z.array(refundSchema.extend(recorder)),
  history: z.array(orderHistoryEntrySchema),
  allowedActions: z.array(orderTransitionActionSchema),
  payments: z.array(adminPaymentSchema.extend(recorder)),
  corrections: z.array(paymentCorrectionSchema),
  canCorrectPayments: z.boolean(),
});
export type AdminOrderDetail = z.infer<typeof adminOrderDetailSchema>;
export const salesmanOrderDetailSchema = detail.extend({
  shopAvailable: z.boolean(),
  visit: fieldVisitSchema
    .pick({
      startedAt: true,
      reviewStatus: true,
      resolvedAt: true,
      lateCompletedAt: true,
    })
    .nullable(),
  refunds: z.array(refundSchema.omit({ notes: true, reference: true })),
  history: z.array(fieldHistoryEntry),
  payments: z.array(fieldPaymentSchema),
});
export type SalesmanOrderDetail = z.infer<typeof salesmanOrderDetailSchema>;
export const orderDetailSchema = z.union([
  adminOrderDetailSchema,
  salesmanOrderDetailSchema,
]);
export type OrderDetail = z.infer<typeof orderDetailSchema>;

export const cancelOrderSchema = submissionSchema.extend({
  token: z.string().min(1),
});
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;

// A separate, opt-in action on an acknowledged Order. No signer information in Shop or Order inputs.
export const requestOrderSignatureBodySchema = submissionSchema.extend({
  recipientEmail: z.string().trim().email().max(254).toLowerCase(),
});
export const requestOrderSignatureSchema =
  requestOrderSignatureBodySchema.extend({
    orderId: entityIdSchema,
  });
export type RequestOrderSignatureInput = z.infer<
  typeof requestOrderSignatureSchema
>;
export const orderSignatureStatusSchema = z
  .object({
    orderId: entityIdSchema,
    status: z.enum([
      'disabled',
      'not_requested',
      'draft',
      'pending',
      'signed',
      'declined',
      'cancelled',
      'expired',
      'failed',
    ]),
    updatedAt: isoDateSchema.nullable(),
  })
  .strict();
export type OrderSignatureStatus = z.infer<typeof orderSignatureStatusSchema>;
export const orderSigningLinkSchema = z
  .object({
    orderId: entityIdSchema,
    signingUrl: z.string().url().startsWith('https://'),
  })
  .strict();
