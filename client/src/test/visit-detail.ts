import {
  adminVisitDetailSchema,
  orderListItemSchema,
  visitListItemSchema,
} from "@sales-app/shared";
import { shopAdmin, store } from "./shop-fixtures";
import { orderDetail } from "./order-detail";

const id = "ea20d7a7-8b5d-4f90-befc-50eac29cfeb2";
const { tenantName, ...admin } = shopAdmin;
const salesman = {
  ...admin,
  id: "df4ab5fb-2509-40a4-a1e6-0a96de39a44f",
  role: "salesman",
  username: "Ravi",
  joinedBy: "direct",
  pendingActivation: false,
  email: "ravi@example.test",
};
export const visitTeam = {
  admin,
  salesmen: [salesman],
  counts: { active: 1, inactive: 0, pending: 0 },
  maxSalesmen: 2,
  remainingSeats: 1,
  invitations: [],
  expiredInvitations: [],
  pagination: {
    limit: 10,
    currentPage: 1,
    totalCount: 1,
    totalPages: 1,
    nextCursor: null,
  },
};

const reading = {
  latitude: 19.119711,
  longitude: 72.84642,
  source: "device_current",
  requestedAccuracy: "high",
  reportedHorizontalAccuracyM: 8,
  permissionPrecision: "precise",
  mockedSignal: "not_mocked",
  fixTimestamp: "2026-12-15T06:00:01.000Z",
  ageAtCaptureMs: 5000,
  distanceToShopM: 1.56,
};
const capturedAt = "2026-12-15T06:00:06.000Z";
const startedAt = "2026-12-15T06:03:11.000Z";
const failureReasons = ["untrusted_shop", "approximate_permission"];
const referenceLocationRevisionId = store.referenceLocation.id;
export const visitOrder = orderListItemSchema.strip().parse({
  ...orderDetail,
  createdByUserId: salesman.id,
  visitId: id,
  intakeMethod: "in_person",
  activeHolds: ["visit_review", "cancellation"],
  cancellationRequest: "pending",
  createdAt: "2026-12-15T06:10:11.000Z",
});
export const visitDetail = adminVisitDetailSchema.parse({
  id,
  tenantId: store.tenantId,
  shopId: store.id,
  shopName: store.name,
  salesmanId: salesman.id,
  salesmanName: salesman.username,
  startedAt,
  sessionStatus: "completed",
  reviewStatus: "review_required",
  canReview: true,
  canForceClose: false,
  notes: "Spoke to the manager.",
  referenceLocationRevisionId,
  reference: store.referenceLocation,
  timeoutMinutes: 30,
  expiresAt: "2026-12-15T06:33:11.000Z",
  endedAt: visitOrder.createdAt,
  hadLivePhoto: true,
  photoDimensions: { width: 1201, height: 901 },
  missingPhotoReason: null,
  failureReasons,
  readingCount: 2,
  policyVersion: 1,
  evidence: {
    referenceLocationRevisionId,
    visitId: id,
    policyVersion: 1,
    failureReasons,
    evidenceCapturedAt: capturedAt,
    serverReceivedAt: startedAt,
    photo: { source: "live_camera", capturedAt },
    interReadingDistanceM: 11.12,
    readings: [
      reading,
      {
        ...reading,
        latitude: 19.119811,
        permissionPrecision: "approximate",
        ageAtCaptureMs: 1500,
        fixTimestamp: "2026-12-15T06:00:04.500Z",
        distanceToShopM: 12.68,
      },
    ],
  },
  order: visitOrder,
  resolvedAt: null,
  reviewedByUserId: null,
  reviewReason: null,
  forceClosedByUserId: null,
  forceCloseReason: null,
  lateCompletedAt: null,
  evidencePurgedAt: null,
});
export const visitRow = visitListItemSchema.strip().parse(visitDetail);
