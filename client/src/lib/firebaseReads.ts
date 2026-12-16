import { firebaseTokenSchema, userSchema, type User } from "@sales-app/shared";
import { initializeApp, deleteApp } from "firebase/app";
import {
  connectAuthEmulator,
  initializeAuth,
  inMemoryPersistence,
  signInWithCustomToken,
  signOut,
} from "firebase/auth";
import {
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getFirestore,
} from "firebase/firestore";
import { FIREBASE_SETTINGS } from "./constants";
import type { ProductSnapshot } from "./productSnapshot";
import { ApiError, requestJson } from "./http";

let generation = 0;
let reader: ReturnType<typeof createReader> | undefined;

function createReader(user: User) {
  const { projectId, apiKey, appId, authHost, dbHost } = FIREBASE_SETTINGS;
  if (!projectId || !apiKey || !appId) {
    throw new Error("Firebase app settings are missing.");
  }
  const demo = projectId.startsWith("demo-");
  if (demo ? !authHost || !dbHost : authHost || dbHost) {
    throw new Error("Check the Firebase project and emulator settings.");
  }

  // Each session gets a fresh in-memory SDK instance. Disposing an old
  // instance cannot invalidate a new account's sign-in or document reads.
  const app = initializeApp(
    { projectId, apiKey, appId },
    `sales-${++generation}`,
  );
  const auth = initializeAuth(app, { persistence: inMemoryPersistence });
  const db = getFirestore(app);
  if (authHost && dbHost) {
    const [host, port] = dbHost.split(":");
    connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, Number(port));
  }
  return {
    app,
    auth,
    db,
    user,
    pending: undefined as Promise<void> | undefined,
  };
}

export async function closeFirebaseReads() {
  const previous = reader;
  reader = undefined;
  if (!previous) return;
  try {
    await signOut(previous.auth);
  } finally {
    await deleteApp(previous.app);
  }
}

async function authorize(owner: NonNullable<typeof reader>) {
  const { token } = await requestJson(
    "/auth/firebase-token",
    firebaseTokenSchema,
    {
      method: "POST",
      body: {},
    },
    owner.user.id,
  );
  if (owner !== reader) throw new Error("Account changed.");
  const { user } = await signInWithCustomToken(owner.auth, token);
  if (user.uid !== owner.user.id) {
    throw new ApiError(401, { error: "Account changed." });
  }
}

export async function readProductSnapshot(
  user: User,
  id: string,
): Promise<ProductSnapshot | null> {
  const owner = (reader ??= createReader(user));
  if (owner.user.id !== user.id || owner.user.tenantId !== user.tenantId) {
    throw new ApiError(401, { error: "Account changed." });
  }
  try {
    if (!owner.auth.currentUser) {
      owner.pending ??= authorize(owner).finally(() => {
        owner.pending = undefined;
      });
      await owner.pending;
    }
    if (owner !== reader) throw new Error("Account changed.");
    const snapshot = await getDocFromServer(
      doc(owner.db, "tenants", user.tenantId, "activeProducts", id),
    );
    if (owner !== reader) throw new Error("Account changed.");
    return snapshot;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (owner !== reader) throw new Error("Account changed.");
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "permission-denied"
    ) {
      // Rules also deny access to missing or archived products. Check the
      // live membership before treating a denied read as session revocation.
      const active = await requestJson(
        "/api/users/me",
        userSchema,
        {},
        user.id,
      );
      if (active.id !== user.id || active.tenantId !== user.tenantId) {
        throw new ApiError(401, { error: "Account changed." });
      }
      // A confirmed denial must replace any previously cached Product.
      return null;
    }
    throw new Error(
      "Couldn’t load the product. Check your connection and retry.",
    );
  }
}
