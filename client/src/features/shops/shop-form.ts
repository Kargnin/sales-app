import {
  z,
  coordinatesSchema,
  createShopSchema,
  deviceLocationSchema,
  referenceLocationSchema,
} from "@sales-app/shared";

// Keep editable text separate from coordinates. Number("") would turn a
// missing latitude or longitude into a plausible point on the map.
const decimal = z
  .string()
  .trim()
  .regex(/^[+-]?(?:\d+\.?\d*|\.\d+)$/, "Enter a decimal coordinate.")
  .transform(Number);
const manualPin = z
  .object({
    source: z.literal("manual"),
    latitude: decimal.pipe(coordinatesSchema.shape.latitude),
    longitude: decimal.pipe(coordinatesSchema.shape.longitude),
  })
  .strict();

export const shopFormSchema = createShopSchema.extend({
  primaryPhone: z
    .string({ required_error: "Enter a phone number with its country code." })
    .transform((value) => value.replace(/[ ()-]/g, ""))
    .pipe(createShopSchema.shape.primaryPhone),
  referenceLocation: z
    .discriminatedUnion("source", [manualPin, deviceLocationSchema])
    .pipe(referenceLocationSchema),
});
export const editShopFormSchema = shopFormSchema.partial({
  referenceLocation: true,
});
export type ShopDraft = z.input<typeof editShopFormSchema>;
