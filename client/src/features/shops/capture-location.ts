import * as Location from "expo-location";
import { deviceLocationSchema, type z } from "@sales-app/shared";

export type CaptureFailure = {
  ok: false;
  message: string;
  needsSettings?: boolean;
};

type CaptureResult =
  { ok: true; proposal: z.infer<typeof deviceLocationSchema> } | CaptureFailure;

export async function captureCurrentLocation(): Promise<CaptureResult> {
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) {
      return {
        ok: false,
        message: permission.canAskAgain
          ? "Location permission denied. Allow access when you retry."
          : "Location permission denied. Allow location access in Settings, then retry.",
        needsSettings: !permission.canAskAgain,
      };
    }
    if (!(await Location.hasServicesEnabledAsync())) {
      return {
        ok: false,
        message: "Location services are off. Turn them on and retry.",
      };
    }

    const precision = permission.android?.accuracy ?? permission.ios?.accuracy;
    if (!precision || precision === "none") {
      return {
        ok: false,
        message: "Location permission details are unavailable.",
      };
    }
    const { coords, timestamp, mocked } =
      await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
    const result = deviceLocationSchema.safeParse({
      source: "device_current",
      latitude: coords.latitude,
      longitude: coords.longitude,
      requestedAccuracy: "high",
      reportedHorizontalAccuracyM: coords.accuracy,
      fixTime: Number.isFinite(timestamp)
        ? new Date(timestamp).toISOString()
        : null,
      permissionPrecision:
        precision === "fine" || precision === "full"
          ? "precise"
          : "approximate",
      mockedSignal:
        mocked === false
          ? "not_mocked"
          : mocked === true
            ? "mocked"
            : "unknown",
    });
    return result.success
      ? { ok: true, proposal: result.data }
      : {
          ok: false,
          message:
            "The device returned an incomplete or invalid reading. Retry for a new fix.",
        };
  } catch {
    return {
      ok: false,
      message: "GPS is unavailable. Check your signal and retry.",
    };
  }
}
