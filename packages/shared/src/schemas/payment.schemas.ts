import { z } from 'zod';
import { positiveAmount } from './amount';

export const markAsPaidSchema = z
  .object({
    paymentMethod: z.enum(['cash', 'upi', 'bank_transfer']),
  })
  .strict();
export type MarkAsPaidInput = z.infer<typeof markAsPaidSchema>;

export const createPaymentBodySchema = markAsPaidSchema.extend({
  amountPaid: positiveAmount(22),
  notes: z.string().max(500).optional(),
});
export type CreatePaymentBodyInput = z.infer<typeof createPaymentBodySchema>;

export const createPaymentSchema = createPaymentBodySchema.extend({
  orderId: z.string().uuid(),
});
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
