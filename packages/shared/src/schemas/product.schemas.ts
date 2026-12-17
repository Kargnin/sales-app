import { z } from 'zod';
import { positiveAmount } from './amount';
import { catalogEntrySchema } from './catalog.schemas';
import {
  entityIdSchema,
  moneySchema,
  listQuery,
  paginationSchema,
  submissionSchema,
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
export const createProductCommandSchema = createProductSchema.extend(
  submissionSchema.shape,
);
export type CreateProductCommand = z.infer<typeof createProductCommandSchema>;

const productEdit = createProductSchema
  .partial()
  .extend({ expectedVersion: versionSchema });
const hasEdit = ({ name, sellingPrice }: z.infer<typeof productEdit>) =>
  name !== undefined || sellingPrice !== undefined;
export const updateProductSchema = productEdit.refine(
  hasEdit,
  'Provide a product edit',
);
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export const updateProductCommandSchema = productEdit
  .extend(submissionSchema.shape)
  .refine(hasEdit, 'Provide a product edit');
export type UpdateProductCommand = z.infer<typeof updateProductCommandSchema>;

const transition = submissionSchema.extend({ expectedVersion: versionSchema });
export const productTransitionSchemas = {
  archive: transition,
  restore: transition,
};
export type ProductTransitionAction = keyof typeof productTransitionSchemas;
export type ProductTransitionCommand = z.infer<typeof transition> & {
  action: ProductTransitionAction;
};

export const productSchema = catalogEntrySchema
  .extend({
    name: createProductSchema.shape.name,
    sellingPrice: moneySchema.refine(
      (value) => value !== '0.00' && value.length <= 13,
      'Expected a positive Product price up to 9999999999.99',
    ),
    createdByUserId: entityIdSchema,
  })
  .refine(
    ({ archivedAt, archivedByUserId }) =>
      (archivedAt === null) === (archivedByUserId === null),
    'Product archive time and actor must be set together',
  );
export type Product = z.infer<typeof productSchema>;

export const productQuerySchema = listQuery({
  search: z.string().trim().max(120).optional(),
  sort: z.enum(['name_asc', 'name_desc']).optional(),
  includeArchived: z.enum(['true', 'false']).optional(),
});

export const productListSchema = z
  .object({
    products: z.array(productSchema),
    pagination: paginationSchema,
  })
  .strict();
