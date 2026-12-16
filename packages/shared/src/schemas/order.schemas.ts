import { z } from 'zod';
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

export const orderItemInputSchema = z
  .object({ productId: entityIdSchema, quantity })
  .strict();

// Only identifiers and quantities belong in saved work. A draft is never proof of submission.
export const orderDraftSchema = z
  .object({
    shopId: entityIdSchema,
    intakeMethod,
    items: z
      .array(orderItemInputSchema)
      .min(1)
      .refine(
        (items) =>
          new Set(items.map((item) => item.productId.toLowerCase())).size ===
          items.length,
        'Each product must appear only once',
      ),
  })
  .strict();
export type OrderDraft = z.infer<typeof orderDraftSchema>;

export const createOrderSchema = orderDraftSchema.extend({
  submissionId: submissionIdSchema,
});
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

const tracking = balanceSchema.extend({
  shopName: z.string().min(1),
  createdAt: isoDateSchema,
  cancellationWindowExpiresAt: isoDateSchema,
  fulfilmentStage,
});

// Explicit Retailer allowlist. Never extend the private document or detail shape here.
export const orderSummarySchema = tracking.extend({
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
      z.literal('pending_collection'),
    ])
    .optional(),
}).refine(validDateRange, 'Expected from before until');
export const orderListItemSchema = tracking.extend({
  shopId: entityIdSchema,
  createdByUserId: entityIdSchema,
  intakeMethod,
  visitId: entityIdSchema.nullable(),
  version: versionSchema,
});
export type OrderListItem = z.infer<typeof orderListItemSchema>;
export const orderListSchema = z
  .object({
    orders: z.array(orderListItemSchema),
    pagination: paginationSchema,
  })
  .strict();

export const orderSchema = orderListItemSchema.extend({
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

const detail = orderSchema.extend({
  shareUrl: shareUrl.nullable(), // No active link, or actor cannot share.
  refunds: z.array(refundSchema),
});
export const adminOrderDetailSchema = detail.extend({
  payments: z.array(adminPaymentSchema),
  corrections: z.array(paymentCorrectionSchema),
  canCorrectPayments: z.boolean(),
});
export const salesmanOrderDetailSchema = detail.extend({
  payments: z.array(fieldPaymentSchema),
});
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
export const requestOrderSignatureSchema = z
  .object({
    orderId: entityIdSchema,
    recipientEmail: z.string().trim().email(),
  })
  .strict();
export const orderSignatureStatusSchema = z
  .object({
    orderId: entityIdSchema,
    status: z.enum([
      'not_requested',
      'pending',
      'signed',
      'declined',
      'expired',
      'failed',
    ]),
    updatedAt: isoDateSchema.nullable(),
  })
  .strict();
export const orderSigningLinkSchema = z
  .object({
    orderId: entityIdSchema,
    signingUrl: z.string().url().startsWith('https://'),
  })
  .strict();
