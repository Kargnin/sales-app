import { z } from 'zod';

// A Visit without qualifying media / location evidence awaits Admin review.
export const createVisitSchema = z
  .object({
    shopId: z.string().uuid(),
    notes: z.string().max(1000).optional(),
  })
  .strict();
export type CreateVisitInput = z.infer<typeof createVisitSchema>;
