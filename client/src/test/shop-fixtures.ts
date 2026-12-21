import {
  shopSchema,
  type Shop,
  type ShopMapItem,
  type User,
  type ShopReview,
} from "@sales-app/shared";

const tenantId = "6df88275-1db1-4801-9da5-ee4b33e3ffb7";
const adminId = "e2fdaca2-cde5-485a-a7ff-4ee2ac705766";
const registeredAt = "2026-12-02T06:00:00.000Z";

export const emptyFieldActivity = {
  totalRevenue: "0.00",
  totalVisits: 0,
  activeSalesmen: 1,
  pendingApprovals: 0,
};

export const shopAdmin: User = {
  id: adminId,
  tenantId,
  username: "Owner",
  email: "owner@example.test",
  phone: null,
  tenantName: "Soap Co",
  role: "admin",
  status: "active",
  createdAt: registeredAt,
};

function makeShop(
  id: string,
  revision: string,
  name: string,
  latitude: number,
  longitude: number,
) {
  return shopSchema.parse({
    id,
    tenantId,
    name,
    version: 3,
    primaryPhone: "+919876543210",
    addressLine: "12 Market Road",
    archivedAt: null,
    archivedByUserId: null,
    createdAt: registeredAt,
    updatedAt: registeredAt,
    updatedByUserId: adminId,
    registeredByUserId: adminId,
    approvalStatus: "approved",
    currentReferenceLocationRevisionId: revision,
    referenceLocation: {
      id: revision,
      shopId: id,
      tenantId,
      revisionNumber: 2,
      latitude,
      longitude,
      source: "manual",
      proposedByUserId: adminId,
      serverReceivedAt: registeredAt,
      confirmationStatus: "pending",
      confirmedByUserId: null,
      confirmedAt: null,
      trustStatus: "untrusted",
      trustPolicyVersion: 1,
    },
  });
}

export const store = makeShop(
  "4939da4d-19eb-45c1-be3a-fdb311874194",
  "3335cacb-017a-4043-a288-64cfb46e136d",
  "Shree General Store",
  19.119697,
  72.84642,
);

export const bakery = makeShop(
  "e6e07ccb-b5ec-4e1a-8425-991ea12c85b6",
  "96df6784-3841-4d2f-bb07-6564c31bdeaa",
  "Corner Bakery",
  19.252,
  72.874,
);

export function mapItem(shop: Shop): ShopMapItem {
  const {
    id,
    name,
    addressLine,
    approvalStatus,
    archivedAt,
    referenceLocation,
  } = shop;
  const { latitude, longitude } = referenceLocation;
  return {
    id,
    name,
    addressLine,
    approvalStatus,
    archivedAt,
    referenceLocation: { latitude, longitude },
  };
}

export const pendingReview: ShopReview = {
  shop: { ...store, approvalStatus: "pending_approval", version: 1 },
  registeredByName: "Ravi Patil",
  lastRejectionReason: null,
  history: [
    {
      id: "1b2c29c8-fe07-4c31-a226-c86aafd3a4ee",
      version: 1,
      actorUserId: store.registeredByUserId,
      actorName: "Ravi Patil",
      createdAt: store.createdAt,
      eventType: "pending_approval",
      reason: null,
    },
  ],
  pagination: {
    currentPage: 1,
    totalCount: 1,
    totalPages: 1,
    limit: 10,
    nextCursor: null,
  },
};
