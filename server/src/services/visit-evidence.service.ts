import {
  visitEvidenceSchema,
  type ShopReferenceLocationRevision,
  type VisitEvidence,
  type VisitEvidenceCapture,
} from '@sales-app/shared';
import { haversineDistance, isWithinTolerance } from '../utils/gps.js';

// The camera and both fixes must belong to the same capture window.
// Time spent uploading the evidence does not count against it.
const maxCaptureAgeMs = 60_000;

// Visit start supplies the validated Shop revision and attaches the camera
// receipt to this Visit in the same transaction as the verification decision.
export function evaluateVisitEvidence(
  visitId: string,
  reference: ShopReferenceLocationRevision,
  { evidenceCapturedAt, readings, photo }: VisitEvidenceCapture,
  serverReceivedAt: string,
): VisitEvidence {
  const reasons = new Set<VisitEvidence['failureReasons'][number]>();
  const capturedAt = Date.parse(evidenceCapturedAt);
  if (readings.length !== 2) reasons.add('missing_readings');
  if (photo.source === 'missing') reasons.add('missing_photo');
  else {
    const photoAgeMs = capturedAt - Date.parse(photo.capturedAt);
    if (photoAgeMs < 0 || photoAgeMs > maxCaptureAgeMs)
      reasons.add('invalid_capture_time');
  }
  if (reference.trustStatus !== 'trusted') reasons.add('untrusted_shop');
  if (capturedAt > Date.parse(serverReceivedAt))
    reasons.add('invalid_capture_time');

  const measured = readings.map((reading) => {
    const ageAtCaptureMs = capturedAt - Date.parse(reading.fixTimestamp);
    const distanceToShopM = haversineDistance(
      reference.latitude,
      reference.longitude,
      reading.latitude,
      reading.longitude,
    );
    const accuracy = reading.reportedHorizontalAccuracyM;
    if (reading.permissionPrecision !== 'precise')
      reasons.add('approximate_permission');
    if (reading.mockedSignal === 'mocked') reasons.add('mocked_location');
    if (reading.mockedSignal === 'unknown') reasons.add('unknown_mock_signal');
    if (accuracy === null || accuracy > 30)
      reasons.add('insufficient_accuracy');
    if (ageAtCaptureMs < 0) reasons.add('invalid_fix_time');
    if (ageAtCaptureMs > maxCaptureAgeMs) reasons.add('stale_reading');
    if (!isWithinTolerance(distanceToShopM)) reasons.add('outside_radius');
    return { ...reading, ageAtCaptureMs, distanceToShopM };
  });

  let interReadingDistanceM = null;
  const [first, second] = measured;
  if (first && second) {
    if (Math.abs(first.ageAtCaptureMs - second.ageAtCaptureMs) < 3_000)
      reasons.add('readings_too_close_in_time');
    interReadingDistanceM = haversineDistance(
      first.latitude,
      first.longitude,
      second.latitude,
      second.longitude,
    );
    if (!isWithinTolerance(interReadingDistanceM))
      reasons.add('inconsistent_readings');
  }

  return visitEvidenceSchema.parse({
    visitId,
    referenceLocationRevisionId: reference.id,
    evidenceCapturedAt,
    serverReceivedAt,
    photo,
    readings: measured,
    interReadingDistanceM,
    policyVersion: 1,
    failureReasons: [...reasons],
  });
}
