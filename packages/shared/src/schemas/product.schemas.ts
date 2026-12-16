import { z } from 'zod';
import { positiveAmount } from './amount';
import { catalogEntrySchema } from './catalog.schemas';
import {
  entityIdSchema,
  moneySchema,
  pageQuerySchema,
  paginationSchema,
  versionSchema,
} from './common.schemas';

export const createProductSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Enter a product name')
      .max(120, 'Use at most 120 characters for the product name')
      .regex(/[^\p{Cc}\s]/u, 'Enter a product name'),
    sellingPrice: positiveAmount(10),
  })
  .strict();
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = createProductSchema
  .partial()
  .extend({ expectedVersion: versionSchema })
  .refine(
    ({ name, sellingPrice }) =>
      name !== undefined || sellingPrice !== undefined,
    'Provide a product edit',
  );
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const productSchema = catalogEntrySchema.extend({
  name: createProductSchema.shape.name,
  sellingPrice: moneySchema.refine(
    (value) => value !== '0.00' && value.length <= 13,
    'Expected a positive Product price up to 9999999999.99',
  ),
  createdByUserId: entityIdSchema,
});
export type Product = z.infer<typeof productSchema>;

export const productQuerySchema = pageQuerySchema.extend({
  search: z.string().trim().max(120).optional(),
  includeArchived: z.enum(['true', 'false']).optional(),
});

export const productListSchema = z
  .object({
    products: z.array(productSchema),
    pagination: paginationSchema,
  })
  .strict();
