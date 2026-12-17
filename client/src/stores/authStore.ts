import { create } from "zustand";
import { Platform } from "react-native";
import type { z } from "zod";
import {
  userSchema,
  type authProviderSchema,
  type AuthState,
  type RegisterBusinessInput,
  type RegisterSalesmanInput,
  type User,
} from "@sales-app/shared";
import { ApiError, requestJson } from "../lib/http";
import {
  clearProviderCookie,
  signInProvider,
  signOutProvider,
} from "../lib/provider";
import { closeFirebaseReads } from "../lib/firebaseReads";
import { queryClient } from "../lib/queryClient";
import { clearVisitPhotoCache } from "../lib/visitPhotoCache";
import { openOrderDraft } from "./orderDraft";
import { useUIStore } from "./uiStore";

interface AuthStore {
  status: AuthState["status"];
  user: User | null;
  identityId: string | null;
  authError: string | null;
  login: (provider: z.infer<typeof authProviderSchema>) => Promise<void>;
  register: (input: RegisterBusinessInput) => Promise<void>;
  registerSalesman: (input: RegisterSalesmanInput) => Promise<void>;
  logout: () => Promise<void>;
  hydrate: () => Promise<void>;
}

let generation = 0;
let logoutPending: { userId?: string } | null = null;
let registration: { owner: number; pending?: Promise<void> } | null = null;

function clearPrivateData() {
  registration = null;
  queryClient.clear();
  clearVisitPhotoCache();
  useUIStore.getState().closeDrawer();
  return closeFirebaseReads();
}

async function expire(message: string | null) {
  generation++;
  useAuthStore.setState({
    status: "signedOut",
    user: null,
    identityId: null,
    authError: message,
  });
  await Promise.all([clearPrivateData(), clearProviderCookie()]);
}

function accountChanged() {
  return new Error("Account changed. Please try again.");
}

function expectedUser({ status, user, identityId }: AuthStore) {
  if (status === "signedIn") return user?.id;
  if (status === "membershipRequired" && identityId) return identityId;
}

// Every API command and SDK read belongs to the session that started it.
export async function withSession<T>(
  send: (userId: string) => Promise<T>,
): Promise<T> {
  const state = useAuthStore.getState();
  const userId = expectedUser(state);
  if (!userId) {
    throw new ApiError(401, { error: "Please sign in." });
  }
  const owner = generation;
  try {
    const result = await send(userId);
    if (owner !== generation) throw accountChanged();
    return result;
  } catch (error) {
    if (
      owner === generation &&
      error instanceof ApiError &&
      (error.status === 401 ||
        (error.membership && state.status === "signedIn"))
    ) {
      await expire("Your session is no longer active. Please sign in again.");
    }
    throw error;
  }
}

async function loadIdentity(attempt: number, signingIn: boolean) {
  if (attempt !== generation) return;
  try {
    const user = await requestJson("/api/users/me", userSchema);
    if (attempt === generation)
      useAuthStore.setState({
        status: "signedIn",
        user,
        identityId: null,
        authError: null,
      });
  } catch (error) {
    if (attempt !== generation) return;
    if (error instanceof ApiError && error.status === 403 && error.membership) {
      useAuthStore.setState({
        status: "membershipRequired",
        user: null,
        identityId: error.membership.identityId,
        authError: null,
      });
    } else if (error instanceof ApiError && error.status === 401) {
      await expire(
        signingIn
          ? "This account couldn’t sign in. Please check your access and try again."
          : null,
      );
    } else {
      // Network failure cannot establish access or invalidate a cookie.
      useAuthStore.setState({
        status: "offline",
        user: null,
        identityId: null,
        authError: null,
      });
    }
  }
}

// A verified identity has at most one membership. If the registration
// acknowledgement was lost, read it before sending another explicit attempt.
async function existingMembership(userId: string) {
  try {
    return await requestJson("/api/users/me", userSchema, {}, userId);
  } catch (error) {
    if (error instanceof ApiError && error.membership?.identityId === userId)
      return null;
    throw error;
  }
}

function register(
  endpoint: string,
  body: RegisterBusinessInput | RegisterSalesmanInput,
) {
  const owner = generation;
  const retry = registration?.owner === owner;
  if (retry && registration?.pending) return registration.pending;
  const pending = withSession(async (userId) => {
    if (retry) {
      const existing = await existingMembership(userId);
      if (existing) return existing;
      if (owner !== generation) throw accountChanged();
    }
    try {
      return await requestJson(
        endpoint,
        userSchema,
        { method: "POST", body },
        userId,
      );
    } catch (error) {
      // The original transaction could finish between the check and the POST.
      if (
        error instanceof ApiError &&
        (error.status === 409 || error.status === 410)
      ) {
        const existing = await existingMembership(userId);
        if (existing) return existing;
      }
      throw error;
    }
  }).then(
    (user) => {
      registration = null;
      generation++;
      useAuthStore.setState({
        status: "signedIn",
        user,
        identityId: null,
        authError: null,
      });
    },
    (error) => {
      if (owner === generation)
        registration =
          error instanceof ApiError && error.status < 500 ? null : { owner };
      throw error;
    },
  );
  registration = { owner, pending };
  return pending;
}

export const useAuthStore = create<AuthStore>((set, get) => ({
  status: "loading",
  user: null,
  identityId: null,
  authError: null,

  login: async (provider) => {
    const attempt = ++generation;
    set({ authError: null });
    const result = await signInProvider(provider);
    if (attempt !== generation) {
      if (get().status === "signedOut") await clearProviderCookie();
      return;
    }
    if (result === "redirect") return;
    await clearPrivateData();
    await loadIdentity(attempt, true);
  },

  register: (input) => register("/auth/register", input),
  registerSalesman: (input) => register("/auth/register-salesman", input),

  logout: async () => {
    const attempt = ++generation;
    logoutPending ??= { userId: expectedUser(get()) };
    openOrderDraft(null);
    set({ status: "loading", user: null, identityId: null, authError: null });
    try {
      await Promise.all([
        clearPrivateData(),
        signOutProvider(logoutPending.userId),
      ]);
      if (attempt !== generation) return;
      logoutPending = null;
      set({ status: "signedOut" });
    } catch {
      if (attempt === generation)
        set({
          status: "offline",
          authError:
            "Couldn’t confirm sign-out. Reconnect and retry before leaving this device.",
        });
    }
  },

  hydrate: async () => {
    if (logoutPending) return get().logout();
    const attempt = ++generation;
    set({ status: "loading", user: null, identityId: null, authError: null });
    await clearPrivateData();
    await loadIdentity(attempt, false);
  },
}));

// Loading and temporary outages say nothing about who owns a saved draft.
useAuthStore.subscribe(({ status, user }, previous) => {
  if (status === previous.status && user === previous.user) return;
  if (status === "signedIn") openOrderDraft(user);
  if (status === "signedOut" || status === "membershipRequired")
    openOrderDraft(null);
});

// Browser cookies are shared by tabs. Recheck on focus without discarding
// unsaved forms during a temporary outage or a normal return to the same user.
export function observeWebSession() {
  if (Platform.OS !== "web") return;
  function onFocus() {
    if (!expectedUser(useAuthStore.getState())) return;
    void withSession((userId) =>
      requestJson("/api/users/me", userSchema, {}, userId),
    ).catch(() => {
      /* withSession already invalidates terminal errors. */
    });
  }
  window.addEventListener("focus", onFocus);
  return () => window.removeEventListener("focus", onFocus);
}
