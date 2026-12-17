import type { Product, User } from "@sales-app/shared";
import { decodeProductSnapshot } from "../../lib/productSnapshot";
import { useAuthStore } from "../../stores/authStore";

const user: User = {
  id: "3ec8640c-47cd-41c6-a41c-12ff33957ef7",
  tenantId: "2b979693-ec82-481d-af75-1882b7c070c8",
  tenantName: "Soap Co",
  username: "admin",
  email: "admin@example.test",
  phone: null,
  role: "admin",
  status: "active",
  createdAt: "2026-12-01T12:00:00.000Z",
};
const product: Product = {
  id: "a9b9a7dd-4393-4d39-aaea-d0de33b6778e",
  tenantId: user.tenantId,
  name: "Soap",
  sellingPrice: "25.50",
  version: 3,
  createdAt: user.createdAt,
  updatedAt: user.createdAt,
  createdByUserId: user.id,
  updatedByUserId: user.id,
  archivedAt: null,
  archivedByUserId: null,
};
const snapshot = { id: product.id, data: () => product };
const otherId = "9d1717eb-318c-47f7-aa9b-15f5084b54db";

beforeEach(() => useAuthStore.setState({ status: "signedIn", user }));
afterEach(() => useAuthStore.setState(useAuthStore.getInitialState()));

it("decodes the current tenant's Product projection", () => {
  expect(decodeProductSnapshot(snapshot)).toEqual(product);
});

it.each([
  ["missing document", undefined],
  ["numeric price", { ...product, sellingPrice: 25.5 }],
  ["different tenant", { ...product, tenantId: otherId }],
  ["different document ID", { ...product, id: otherId }],
  [
    "archived product",
    { ...product, archivedAt: user.createdAt, archivedByUserId: user.id },
  ],
  ["private catalog record", { ...product, nameKey: "soap" }],
  ["unexpected credential", { ...product, token: "private" }],
] as const)("rejects invalid snapshots with %s", (_, data) => {
  expect(() =>
    decodeProductSnapshot({ id: snapshot.id, data: () => data }),
  ).toThrow("Invalid product snapshot.");
});

it("checks the active session when a snapshot arrives after sign-out", () => {
  useAuthStore.setState({ status: "signedOut", user: null });
  expect(() => decodeProductSnapshot(snapshot)).toThrow("Please sign in.");
});
