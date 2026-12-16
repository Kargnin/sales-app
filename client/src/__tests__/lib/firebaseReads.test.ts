import { initializeApp, deleteApp } from "firebase/app";
import {
  signInWithCustomToken,
  signOut,
  initializeAuth,
  inMemoryPersistence,
} from "firebase/auth";
import {
  getDocFromServer,
  doc,
  connectFirestoreEmulator,
} from "firebase/firestore";
import type { User } from "@sales-app/shared";
import {
  closeFirebaseReads,
  readProductSnapshot,
} from "../../lib/firebaseReads";
import { FIREBASE_SETTINGS } from "../../lib/constants";
import { requestJson } from "../../lib/http";

jest.unmock("../../lib/firebaseReads");
jest.mock("../../lib/constants", () => ({
  FIREBASE_SETTINGS: {
    projectId: "demo-sales-app",
    appId: "demo",
    apiKey: "demo",
    authHost: "127.0.0.1:19089",
    dbHost: "127.0.0.1:18180",
  },
}));
jest.mock("../../lib/http", () => ({
  ...jest.requireActual("../../lib/http"),
  requestJson: jest.fn(),
}));
jest.mock("firebase/app", () => ({
  initializeApp: jest.fn(() => ({})),
  deleteApp: jest.fn(),
}));
jest.mock("firebase/auth", () => ({
  initializeAuth: jest.fn(() => ({ currentUser: null })),
  inMemoryPersistence: {},
  connectAuthEmulator: jest.fn(),
  signInWithCustomToken: jest.fn(),
  signOut: jest.fn(),
}));
jest.mock("firebase/firestore", () => ({
  connectFirestoreEmulator: jest.fn(),
  getFirestore: jest.fn(() => ({})),
  doc: jest.fn(),
  getDocFromServer: jest.fn(),
}));

const user: User = {
  id: "e2fdaca2-cde5-485a-a7ff-4ee2ac705766",
  tenantId: "6df88275-1db1-4801-9da5-ee4b33e3ffb7",
  email: "admin@example.com",
  phone: null,
  role: "admin",
  username: "Owner",
  tenantName: "Store",
  status: "active",
  createdAt: "2026-11-01T12:20:00.000Z",
};
const signIn = signInWithCustomToken as jest.Mock;
const read = getDocFromServer as jest.Mock;
beforeEach(() => {
  jest.mocked(requestJson).mockResolvedValue({ token: "fixture" });
  signIn.mockResolvedValue({ user: { uid: user.id } });
  read.mockResolvedValue({ id: "p", data: () => ({}) });
});

afterEach(async () => {
  await closeFirebaseReads();
  jest.clearAllMocks();
  FIREBASE_SETTINGS.projectId = "demo-sales-app";
});

it("uses one memory-only custom token for overlapping reads of scoped Product projections", async () => {
  await Promise.all([
    readProductSnapshot(user, "first"),
    readProductSnapshot(user, "second"),
  ]);
  expect(requestJson).toHaveBeenCalledTimes(1);
  expect(requestJson).toHaveBeenCalledWith(
    "/auth/firebase-token",
    expect.anything(),
    { method: "POST", body: {} },
    user.id,
  );
  expect(initializeAuth).toHaveBeenCalledWith(expect.anything(), {
    persistence: inMemoryPersistence,
  });
  expect(signIn).toHaveBeenCalledWith(expect.anything(), "fixture");
  expect(connectFirestoreEmulator).toHaveBeenCalledWith(
    expect.anything(),
    "127.0.0.1",
    18180,
  );
  expect(doc).toHaveBeenCalledWith(
    expect.anything(),
    "tenants",
    user.tenantId,
    "activeProducts",
    "first",
  );
  expect(read).toHaveBeenCalledTimes(2);
});

it("rejects a custom token for a different user", async () => {
  signIn.mockResolvedValue({ user: { uid: "other" } });
  await expect(readProductSnapshot(user, "p")).rejects.toMatchObject({
    status: 401,
  });
  expect(read).not.toHaveBeenCalled();
});

it("terminates the SDK app on logout and discards a late read", async () => {
  let release!: (value: unknown) => void;
  let notify!: () => void;
  const started = new Promise<void>((resolve) => {
    notify = resolve;
  });
  read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
        notify();
      }),
  );
  const pending = readProductSnapshot(user, "p");
  await started;
  await closeFirebaseReads();
  release({ id: "p" });
  await expect(pending).rejects.toThrow("Account changed");
  expect(signOut).toHaveBeenCalledTimes(1);
  expect(deleteApp).toHaveBeenCalledTimes(1);
});

it("rechecks membership on a denied read and propagates revocation", async () => {
  read.mockRejectedValue({ code: "permission-denied" });
  jest
    .mocked(requestJson)
    .mockResolvedValueOnce({ token: "fixture" })
    .mockRejectedValueOnce({ status: 401 });
  await expect(readProductSnapshot(user, "p")).rejects.toMatchObject({
    status: 401,
  });
  expect(requestJson).toHaveBeenLastCalledWith(
    "/api/users/me",
    expect.anything(),
    {},
    user.id,
  );
});

it("never points a live project at a partially configured emulator", async () => {
  FIREBASE_SETTINGS.projectId = "sales-live";
  await expect(readProductSnapshot(user, "p")).rejects.toThrow(
    "emulator settings",
  );
  expect(initializeApp).not.toHaveBeenCalled();
});

it("distinguishes an unavailable Product from a transient refresh failure", async () => {
  read.mockRejectedValueOnce({ code: "permission-denied" });
  jest
    .mocked(requestJson)
    .mockResolvedValueOnce({ token: "fixture" })
    .mockResolvedValueOnce(user);
  await expect(readProductSnapshot(user, "p")).resolves.toBeNull();
});
