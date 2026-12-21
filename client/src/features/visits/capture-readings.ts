import * as Location from "expo-location";
import {
  visitEvidenceCaptureSchema,
  type VisitEvidenceCapture,
} from "@sales-app/shared";
import { evidenceLabels, photoReasons } from "./visit-labels";

type Reading = VisitEvidenceCapture["readings"][number];
type Readings = { readings: Reading[]; issue?: string };

const gapMs = 3000;
const timeoutMs = 30_000;
const maxAgeMs = 60_000;

async function currentFix(permissionPrecision: Reading["permissionPrecision"]) {
  const { coords, timestamp, mocked } = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
    // SDK 56 uses this interval as the maximum cached fix age on Android.
    timeInterval: 0,
    mayShowUserSettingsDialog: false,
  });
  const accuracy = coords.accuracy;
  return visitEvidenceCaptureSchema.shape.readings.element.safeParse({
    source: "device_current",
    requestedAccuracy: "high",
    latitude: coords.latitude,
    longitude: coords.longitude,
    reportedHorizontalAccuracyM:
      accuracy !== null && Number.isFinite(accuracy) && accuracy > 0
        ? accuracy
        : null,
    fixTimestamp: Number.isFinite(timestamp)
      ? new Date(timestamp).toJSON()
      : null,
    permissionPrecision,
    mockedSignal:
      mocked === true ? "mocked" : mocked === false ? "not_mocked" : "unknown",
  }).data;
}

export async function captureReadings(
  signal: AbortSignal,
  onReading: (step: "first" | "second") => void,
): Promise<Readings> {
  const readings: Reading[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (signal.aborted) return { readings };
    if (!permission.granted)
      return {
        readings,
        issue:
          "Location permission denied. Allow precise location in Settings to retry.",
      };
    const accuracy = permission.android?.accuracy ?? permission.ios?.accuracy;
    if (!accuracy || accuracy === "none")
      return {
        readings,
        issue: "Location permission details are unavailable.",
      };
    const precision =
      accuracy === "fine" || accuracy === "full" ? "precise" : "approximate";
    onReading("first");
    // One deadline for both fixes. Expo's one-shot requests cannot be
    // aborted. Ignore late callbacks so they cannot change frozen evidence.
    const collect = async (): Promise<Readings> => {
      if (!(await Location.hasServicesEnabledAsync()))
        return {
          readings,
          issue: "Location services are off. Turn them on and retry.",
        };
      let issue: string | undefined;
      for (let i = 0; i < 2; i++) {
        if (closed || signal.aborted) break;
        if (i === 1) {
          onReading("second");
          await new Promise((resolve) => setTimeout(resolve, gapMs));
          if (closed || signal.aborted) break;
        }
        const fix = await currentFix(precision).catch(() => undefined);
        if (closed || signal.aborted) break;
        if (fix) readings.push(fix);
        else
          issue =
            "Couldn’t get a valid GPS reading. Check your signal and retry.";
      }
      return { readings, issue };
    };
    return await Promise.race([
      collect(),
      new Promise<Readings>((resolve) => {
        timer = setTimeout(() => {
          resolve({
            readings,
            issue: "Couldn’t get both GPS readings in 30 seconds.",
          });
        }, timeoutMs);
      }),
    ]);
  } catch {
    return {
      readings,
      issue: "GPS is unavailable. Check your signal and retry.",
    };
  } finally {
    closed = true;
    clearTimeout(timer);
  }
}

// Surface device issues before submission. The server separately measures
// distances, checks the reference and determines the Visit outcome.
export function captureWarnings(
  { readings, photo, evidenceCapturedAt }: VisitEvidenceCapture,
  issue?: string,
) {
  const warnings = new Set<string>();
  const captured = Date.parse(evidenceCapturedAt);
  if (issue) warnings.add(issue);
  else if (readings.length < 2) warnings.add(evidenceLabels.missing_readings);
  if (photo.source === "missing") warnings.add(photoReasons[photo.reason]);
  else {
    const age = captured - Date.parse(photo.capturedAt);
    if (age < 0 || age > maxAgeMs)
      warnings.add(evidenceLabels.invalid_capture_time);
  }
  for (const reading of readings) {
    if (reading.permissionPrecision === "approximate")
      warnings.add(evidenceLabels.approximate_permission);
    if (reading.mockedSignal === "mocked")
      warnings.add(evidenceLabels.mocked_location);
    if (reading.mockedSignal === "unknown")
      warnings.add(evidenceLabels.unknown_mock_signal);
    const accuracy = reading.reportedHorizontalAccuracyM;
    if (accuracy === null || accuracy > 30)
      warnings.add(evidenceLabels.insufficient_accuracy);
    const age = captured - Date.parse(reading.fixTimestamp);
    if (age < 0) warnings.add(evidenceLabels.invalid_fix_time);
    if (age > maxAgeMs) warnings.add(evidenceLabels.stale_reading);
  }
  const [a, b] = readings;
  if (
    a &&
    b &&
    Math.abs(Date.parse(a.fixTimestamp) - Date.parse(b.fixTimestamp)) < gapMs
  )
    warnings.add(evidenceLabels.readings_too_close_in_time);
  return [...warnings];
}
