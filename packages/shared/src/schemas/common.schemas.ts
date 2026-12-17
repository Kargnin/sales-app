import { z } from 'zod';

export const entityIdSchema = z.string().uuid();
export const submissionIdSchema = z.string().uuid();
export const submissionSchema = z
  .object({ submissionId: submissionIdSchema })
  .strict();
export type Submission = z.infer<typeof submissionSchema>;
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
const pageParameter = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^[1-9]\d*$/)
      .transform(Number),
  ])
  .pipe(pageSize);
const cursor = z
  .string()
  .min(40)
  .max(2048)
  .regex(/^[\w-]+$/);

// Cap direct jumps (and their skipped reads). Continue past page 100 with
// the server's cursor, keeping the same filters and limit.
export function listQuery<T extends z.ZodRawShape>(filters: T) {
  return z
    .object({
      ...filters,
      page: pageParameter.optional(),
      limit: pageParameter.default(10),
      cursor: cursor.optional(),
    })
    .strict()
    .refine((q) => !q.page || !q.cursor, {
      path: ['page'],
      message: 'Use either page or cursor',
    })
    .transform((q) => ({ ...q, page: q.page ?? 1 }));
}
export const pageQuerySchema = listQuery({});
export type PageQuery = z.infer<typeof pageQuerySchema>;

// All timestamps in Firestore use the canonical UTC millisecond representation.
const bound = isoDateSchema.transform((value) => new Date(value).toISOString());
export const dateFilters = { from: bound.optional(), until: bound.optional() };
export function validDateRange({
  from,
  until,
}: {
  from?: string;
  until?: string;
}) {
  return !from || !until || from < until;
}

export const paginationSchema = z
  .object({
    totalCount: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
    currentPage: pageNumber,
    limit: pageSize,
    nextCursor: cursor.nullable(),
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
export const tenantClosureSchema = z
  .object({
    closureId: entityIdSchema,
    closureRequestedAt: isoDateSchema,
    eraseAfter: isoDateSchema,
  })
  .strict();
export type TenantClosure = z.infer<typeof tenantClosureSchema>;
export const tenantClosingSchema = requestErrorSchema.extend({
  ...tenantClosureSchema.shape,
  code: z.literal('TENANT_CLOSING'),
  identityId: entityIdSchema,
});
export const apiErrorSchema = z.union([
  membershipRequiredSchema,
  tenantClosingSchema,
  requestErrorSchema,
]);
export type ApiError = z.infer<typeof apiErrorSchema>;

export const successSchema = z.object({ success: z.literal(true) }).strict();
