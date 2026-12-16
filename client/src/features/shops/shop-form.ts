import { z } from "zod";
import {
  coordinatesSchema,
  createShopSchema,
  deviceLocationSchema,
  referenceLocationSchema,
} from "@sales-app/shared";
import * as Location from "expo-location";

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
  primaryPhone: z.string().trim().pipe(createShopSchema.shape.primaryPhone),
  referenceLocation: z
    .discriminatedUnion("source", [manualPin, deviceLocationSchema])
    .pipe(referenceLocationSchema),
});
export const editShopFormSchema = shopFormSchema.partial({
  referenceLocation: true,
});
export type ShopDraft = z.input<typeof editShopFormSchema>;

export async function captureCurrentLocation() {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted)
    throw new Error("Allow location access to capture your current position.");

  const precision = permission.android?.accuracy ?? permission.ios?.accuracy;
  if (!precision || precision === "none") {
    throw new Error("Location permission details are unavailable.");
  }

  const { coords, timestamp, mocked } = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
  });

  return deviceLocationSchema.parse({
    source: "device_current",
    latitude: coords.latitude,
    longitude: coords.longitude,
    requestedAccuracy: "high",
    reportedHorizontalAccuracyM: coords.accuracy,
    fixTime: new Date(timestamp).toISOString(),
    permissionPrecision:
      precision === "fine" || precision === "full" ? "precise" : "approximate",
    mockedSignal:
      mocked === undefined ? "unknown" : mocked ? "mocked" : "not_mocked",
  });
}
