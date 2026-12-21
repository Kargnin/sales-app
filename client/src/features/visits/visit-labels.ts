import type { Visit, VisitListItem } from "@sales-app/shared";

export const sessionLabels = {
  active: "Active",
  completed: "Completed",
  expired: "Expired",
  force_closed: "Force closed",
} satisfies Record<Visit["sessionStatus"], string>;

export const reviewLabels = {
  pending_completion: "Pending completion",
  review_required: "Needs review",
  auto_verified: "GPS verified",
  admin_accepted: "Accepted by Admin",
  admin_rejected: "Rejected by Admin",
} satisfies Record<Visit["reviewStatus"], string>;

export const photoReasons = {
  permission_denied: "Camera permission denied",
  camera_unavailable: "Camera unavailable",
  capture_failed: "Capture failed",
  upload_failed: "Upload failed",
};

export function verificationLabel(visit: VisitListItem) {
  if (visit.reviewStatus === "review_required" && !visit.canReview)
    return visit.sessionStatus === "active"
      ? "Unverified · Awaiting completion"
      : "Incomplete · Unverified";
  if (
    visit.reviewStatus === "pending_completion" &&
    visit.sessionStatus !== "active"
  )
    return "No completion";
  return reviewLabels[visit.reviewStatus];
}

export const evidenceLabels = {
  missing_readings: "Missing GPS readings",
  missing_photo: "Missing live photo",
  untrusted_shop: "Untrusted shop location",
  approximate_permission: "Approximate location only",
  mocked_location: "Mock location detected",
  unknown_mock_signal: "Couldn’t verify mock location status",
  insufficient_accuracy: "Insufficient or missing GPS accuracy",
  stale_reading: "Outdated GPS reading",
  invalid_fix_time: "Invalid GPS time",
  invalid_capture_time: "Photo or evidence time outside the capture window",
  late_completion: "Completion received after the session ended",
  outside_radius: "Outside shop radius",
  readings_too_close_in_time: "GPS readings too close in time",
  inconsistent_readings: "Inconsistent GPS readings",
} satisfies Record<Visit["failureReasons"][number], string>;
