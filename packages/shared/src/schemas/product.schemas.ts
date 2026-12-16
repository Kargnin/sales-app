import { z } from 'zod';
import { positiveAmount } from './amount';

// ─── Step schemas (product onboarding wizard) ─────

/** Step 1: Basic Info & Category */
export const step1BasicInfoSchema = z.object({
  name: z.string().min(1, 'Product name is required').max(255),
  description: z.string().optional(),
  category: z.string().optional(),
});
export type Step1BasicInfoInput = z.infer<typeof step1BasicInfoSchema>;

/** Step 2: Pricing & Media */
export const step2PricingSchema = z.object({
  price: z.number().positive('Price must be greater than 0'),
  unit: z.string().min(1, 'Unit is required').max(50),
  imageUri: z.string().optional(), // client-side URI, server maps to imageUrl
});
export type Step2PricingInput = z.infer<typeof step2PricingSchema>;

/** Product entry form values */
export const productWizardSchema =
  step1BasicInfoSchema.merge(step2PricingSchema);
export type ProductWizardInput = z.infer<typeof productWizardSchema>;

export const createProductSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/[^\p{Cc}\s]/u),
    sellingPrice: positiveAmount(10),
  })
  .strict();
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = createProductSchema
  .partial()
  .extend({
    expectedVersion: z.number().int().positive(),
  })
  .refine(
    ({ name, sellingPrice }) =>
      name !== undefined || sellingPrice !== undefined,
    'Provide a product edit',
  );
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
