import { z } from 'zod';

export const orderItemInputSchema = z
  .object({
    productId: z.string().uuid(),
    quantity: z.number().int().positive().max(2147483647),
  })
  .strict();

export const createOrderSchema = z
  .object({
    shopId: z.string().uuid(),
    items: z
      .array(orderItemInputSchema)
      .min(1)
      .refine(
        (items) =>
          new Set(items.map((item) => item.productId.toLowerCase())).size ===
          items.length,
        'Each product must appear only once',
      ),
    intakeMethod: z.enum(['in_person', 'phone']),
  })
  .strict();
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const cancelOrderSchema = z
  .object({
    token: z.string().min(1),
  })
  .strict();
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;
