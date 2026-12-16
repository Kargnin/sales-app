import { z } from 'zod';
import { PaymentMethod, PaymentStatus } from '../types/enums';
import { positiveAmount } from './amount';
import {
  entityIdSchema,
  isoDateSchema,
  moneySchema,
  submissionSchema,
  versionSchema,
} from './common.schemas';

const method = z.nativeEnum(PaymentMethod);
const recordedAmount = moneySchema.refine((amount) => amount !== '0.00');
const reason = z.string().trim().min(1).max(500);

export const markAsPaidSchema = submissionSchema.extend({
  paymentMethod: method,
});
export type MarkAsPaidInput = z.infer<typeof markAsPaidSchema>;

export const createPaymentBodySchema = markAsPaidSchema.extend({
  amountPaid: positiveAmount(22),
  notes: z.string().max(500).optional(),
});
export type CreatePaymentBodyInput = z.infer<typeof createPaymentBodySchema>;

export const createPaymentSchema = createPaymentBodySchema.extend({
  orderId: entityIdSchema,
});
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;

export const createRefundSchema = submissionSchema.extend({
  amount: positiveAmount(22),
  refundMethod: method,
});
export type CreateRefundInput = z.infer<typeof createRefundSchema>;

const correction = z
  .object({
    paymentId: entityIdSchema,
    effectiveAmount: moneySchema, // May be zero, unlike a recorded collection.
    reason,
  })
  .strict();
export const correctPaymentSchema = correction.merge(submissionSchema);
export type CorrectPaymentInput = z.infer<typeof correctPaymentSchema>;

const ledgerEntry = z
  .object({
    id: entityIdSchema,
    orderId: entityIdSchema,
    recordedByUserId: entityIdSchema,
  })
  .strict();

export const paymentSchema = ledgerEntry.extend({
  paymentDate: isoDateSchema,
  amountPaid: recordedAmount,
  paymentMethod: method,
  notes: z.string().max(500).nullable(),
});
export type Payment = z.infer<typeof paymentSchema>;

export const refundSchema = ledgerEntry.extend({
  createdAt: isoDateSchema,
  amount: recordedAmount,
  refundMethod: method,
});
export type Refund = z.infer<typeof refundSchema>;

export const paymentCorrectionSchema = correction.extend({
  id: entityIdSchema,
  orderId: entityIdSchema,
  correctedByUserId: entityIdSchema,
  createdAt: isoDateSchema,
  version: versionSchema,
});
export type PaymentCorrection = z.infer<typeof paymentCorrectionSchema>;

// Field staff see the effective amount. Only the Admin can inspect corrections.
export const fieldPaymentSchema = paymentSchema
  .omit({ amountPaid: true, notes: true })
  .extend({
    effectiveAmount: moneySchema,
  });
export const adminPaymentSchema = paymentSchema.extend({
  effectiveAmount: moneySchema,
});

export const balanceSchema = z
  .object({
    id: entityIdSchema,
    totalAmount: recordedAmount,
    paidAmount: moneySchema,
    outstandingAmount: moneySchema,
    paymentStatus: z.nativeEnum(PaymentStatus),
    cancelledAt: isoDateSchema.nullable(),
    refundStatus: z
      .enum(['not_required', 'due', 'partially_refunded', 'refunded'])
      .nullable(),
    refundedAmount: moneySchema,
    refundDue: moneySchema,
    updatedAt: isoDateSchema,
  })
  .strict();
const ledgerReceipt = balanceSchema
  .merge(submissionSchema)
  .extend({ version: versionSchema });
export const paymentReceiptSchema = ledgerReceipt.extend({
  payment: paymentSchema,
});
export const refundReceiptSchema = ledgerReceipt.extend({
  refund: refundSchema,
});
export const paymentCorrectionReceiptSchema = ledgerReceipt.extend({
  correction: paymentCorrectionSchema,
});
