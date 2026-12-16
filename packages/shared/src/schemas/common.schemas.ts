import { z } from 'zod';

export const entityIdSchema = z.string().uuid();
export const submissionIdSchema = z.string().uuid();
export const versionSchema = z.number().int().positive();
export const isoDateSchema = z.string().datetime();
export const moneySchema = z
  .string()
  .regex(
    /^(0|[1-9]\d*)\.\d{2}$/,
    'Expected a decimal INR amount with two fractional digits',
  );

const pageNumber = z.number().int().positive();
const pageSize = pageNumber.max(100);
export const pageQuerySchema = z
  .object({
    page: z.coerce.number().pipe(pageNumber).default(1),
    limit: z.coerce.number().pipe(pageSize).default(10),
  })
  .strict();
export type PageQuery = z.infer<typeof pageQuerySchema>;

export const paginationSchema = z
  .object({
    totalCount: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
    currentPage: pageNumber,
    limit: pageSize,
  })
  .strict();
export type Pagination = z.infer<typeof paginationSchema>;

const requestErrorSchema = z
  .object({
    error: z.string().min(1),
    // Nested paths use a dot per segment, e.g. items.0.quantity.
    fields: z.record(z.array(z.string())).optional(),
    current: z.unknown().optional(),
  })
  .strict();
export const membershipRequiredSchema = requestErrorSchema.extend({
  code: z.literal('MEMBERSHIP_REQUIRED'),
  identityId: entityIdSchema,
});
export const apiErrorSchema = z.union([
  membershipRequiredSchema,
  requestErrorSchema,
]);
export type ApiError = z.infer<typeof apiErrorSchema>;

export const successSchema = z.object({ success: z.literal(true) }).strict();
