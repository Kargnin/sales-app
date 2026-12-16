import { z } from 'zod';

export const step1ShopIdentitySchema = z.object({
  name: z.string().min(1, 'Shop name is required').max(255),
  ownerName: z.string().min(1, 'Primary owner name is required').max(150),
  phone: z
    .string()
    .regex(/^\d{10}$/, { message: 'Phone number must be exactly 10 digits' }),
  imageUrl: z.string().nullable().optional(),
  additionalOwners: z
    .array(
      z.object({
        name: z.string().optional(),
        phone: z.string().optional(),
      }),
    )
    .optional(),
});
export type Step1ShopIdentityInput = z.infer<typeof step1ShopIdentitySchema>;

export const step2ShopLocationSchema = z.object({
  address: z.string().min(1, 'Street address is required'),
  pinCode: z
    .string()
    .min(1, 'PIN Code is required')
    .regex(/^\d{6}$/, { message: 'PIN Code must be a 6-digit number' }),
  city: z.string().min(1, 'City is required'),
  state: z.string().min(1, 'State is required'),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});
export type Step2ShopLocationInput = z.infer<typeof step2ShopLocationSchema>;

const point = z
  .object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
  })
  .strict();

const referenceLocationSchema = z.discriminatedUnion('source', [
  point.extend({ source: z.literal('manual') }),
  point.extend({ source: z.literal('geocoded') }),
  point.extend({
    source: z.literal('device_current'),
    requestedAccuracy: z.enum(['high', 'highest']),
    reportedHorizontalAccuracyM: z.number().finite().positive(),
    fixTime: z
      .string()
      .datetime({ offset: true })
      .refine((s) => Number.isFinite(Date.parse(s))),
    permissionPrecision: z.enum(['precise', 'approximate']),
    mockedSignal: z.enum(['not_mocked', 'mocked', 'unknown']),
  }),
]);

export const createShopSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    primaryPhone: z.string().regex(/^\+[0-9]{8,15}$/),
    addressLine: z
      .string()
      .trim()
      .max(240)
      .regex(/^[^\p{Cc}]*$/u)
      .transform((s) => s || null)
      .optional(),
    referenceLocation: referenceLocationSchema,
  })
  .strict();
export type CreateShopInput = z.infer<typeof createShopSchema>;

export const updateShopSchema = createShopSchema
  .partial()
  .extend({
    expectedVersion: z.number().int().positive(),
    addressLine: createShopSchema.shape.addressLine.nullable(),
  })
  .refine(
    ({ expectedVersion, ...fields }) => Object.keys(fields).length > 0,
    'Provide a shop edit',
  );
export type UpdateShopInput = z.infer<typeof updateShopSchema>;

export const approveShopSchema = z
  .object({ expectedVersion: z.number().int().positive() })
  .strict();
export const rejectShopSchema = approveShopSchema.extend({
  reason: z.string().trim().min(1).max(500),
});
