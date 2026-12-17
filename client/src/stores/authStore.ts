import { create } from "zustand";
import { Platform } from "react-native";
import type { z } from "zod";
import {
  cancelClosureSchema,
  requestClosureSchema,
  successSchema,
  tenantClosureSchema,
  userSchema,
  type authProviderSchema,
  type AuthState,
  type RegisterBusinessInput,
  type RegisterSalesmanInput,
  type TenantClosure,
  type User,
} from "@sales-app/shared";
import { formatTimestamp } from "../lib/format";
import { ApiError, requestJson } from "../lib/http";
import {
  clearProviderCookie,
  signInProvider,
  signOutProvider,
} from "../lib/provider";
import { closeFirebaseReads } from "../lib/firebaseReads";
import { queryClient } from "../lib/queryClient";
import { resetTelemetry, trackOutcome } from "../lib/telemetry";
import { clearVisitPhotoCache } from "../lib/visitPhotoCache";
import { openOrderDraft } from "./orderDraft";
import { useUIStore } from "./uiStore";

interface AuthStore {
  status: AuthState["status"];
  user: User | null;
  identityId: string | null;
  closure: TenantClosure | null;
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
  resetTelemetry();
  queryClient.clear();
  clearVisitPhotoCache();
  useUIStore.getState().closeDrawer();
  return closeFirebaseReads().catch(() => {
    throw new Error(
      "Couldn’t close the previous session on this device. Try again.",
    );
  });
}

async function expire(message: string | null) {
  const attempt = ++generation;
  useAuthStore.setState({
    status: "signedOut",
    user: null,
    identityId: null,
    closure: null,
    authError: message,
  });
  try {
    await Promise.all([clearPrivateData(), clearProviderCookie()]);
  } catch {
    if (attempt === generation)
      useAuthStore.setState({
        authError: [
          message,
          "Couldn’t clear the previous sign-in on this device.",
        ]
          .filter(Boolean)
          .join(" "),
      });
  }
}

function accountChanged() {
  return new Error("Account changed. Please try again.");
}

function expectedUser({ status, user, identityId }: AuthStore) {
  if (status === "signedIn") return user?.id;
  if (status === "membershipRequired" && identityId) return identityId;
}

function enterRecovery(error: NonNullable<ApiError["closing"]>) {
  const { identityId, closureId, closureRequestedAt, eraseAfter } = error;
  const wasActive = expectedUser(useAuthStore.getState());
  generation++;
  useAuthStore.setState({
    status: "tenantClosing",
    user: null,
    identityId,
    closure: { closureId, closureRequestedAt, eraseAfter },
    authError: null,
  });
  if (wasActive) return clearPrivateData();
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
    if (owner === generation && error instanceof ApiError) {
      if (error.status === 403 && error.closing) {
        // A different browser tab may already have signed back in for recovery.
        await enterRecovery(error.closing);
      } else if (
        error.status === 401 ||
        (error.membership && state.status === "signedIn")
      ) {
        await expire("Your session is no longer active. Please sign in again.");
      }
    }
    throw error;
  }
}

async function loadIdentity(
  attempt: number,
  signingIn: boolean,
  expectedId?: string,
) {
  if (attempt !== generation) return;
  try {
    const user = await requestJson("/api/users/me", userSchema, {}, expectedId);
    if (attempt === generation) {
      useAuthStore.setState({
        status: "signedIn",
        user,
        identityId: null,
        closure: null,
        authError: null,
      });
      if (signingIn) trackOutcome("sign_in", "success");
    }
  } catch (error) {
    if (attempt !== generation) return;
    if (signingIn)
      trackOutcome(
        "sign_in",
        error instanceof ApiError && error.membership
          ? "success"
          : error instanceof ApiError && error.status < 500
            ? "rejected"
            : "error",
      );
    if (error instanceof ApiError && error.status === 403 && error.closing) {
      await enterRecovery(error.closing);
    } else if (
      error instanceof ApiError &&
      error.status === 403 &&
      error.membership
    ) {
      useAuthStore.setState({
        status: "membershipRequired",
        user: null,
        identityId: error.membership.identityId,
        closure: null,
        authError: null,
      });
    } else if (error instanceof ApiError && error.status === 401) {
      await expire(
        signingIn
          ? "This account couldn’t sign in. Please check your access and try again."
          : expectedId
            ? "This session is no longer active. Sign in again to check whether you can still cancel closure."
            : null,
      );
    } else {
      // Offline has no access. Keep the known identity so sign-out cannot
      // revoke a different account's cookie after a browser tab switch.
      useAuthStore.setState({
        status: "offline",
        user: null,
        identityId: expectedId ?? null,
        closure: null,
        authError: error instanceof Error ? error.message : null,
      });
    }
  }
}

const closurePath = "/api/tenant/closure";

export async function requestTenantClosure(submissionId: string) {
  const { user } = useAuthStore.getState();
  if (!user) throw accountChanged();
  const owner = generation;
  const body = requestClosureSchema.parse({ submissionId, confirm: true });
  let closure: TenantClosure;
  try {
    closure = await withSession((id) =>
      requestJson(
        closurePath,
        tenantClosureSchema,
        { method: "POST", body },
        id,
      ),
    );
  } catch (error) {
    if (owner !== generation) return;
    if (error instanceof ApiError && error.status < 500 && error.status !== 409)
      throw error;
    // A lost acknowledgement may have left this device with a revoked session.
    // Check it before allowing a retry, without sending another command.
    await loadIdentity(owner, false, user.id);
    if (owner !== generation) return;
    if (useAuthStore.getState().status !== "signedIn") {
      await clearPrivateData();
      return;
    }
    throw new Error(
      "Couldn’t confirm closure. Check your connection and try again.",
    );
  }
  await expire(
    `Closure requested. Sign in with the same Admin account before ${formatTimestamp(closure.eraseAfter)} (local time) to cancel.`,
  );
}

// Recovery has no normal member session. Only check this closure or cancel it,
// binding both requests to the verified account and the displayed closure.
export async function recoverTenant(
  closureId: string,
  action: "check" | { submissionId: string },
) {
  const { status, identityId, closure } = useAuthStore.getState();
  if (
    status !== "tenantClosing" ||
    !identityId ||
    closureId !== closure?.closureId
  )
    throw accountChanged();
  const owner = generation;
  try {
    if (action === "check") {
      const current = await requestJson(
        closurePath,
        tenantClosureSchema,
        {},
        identityId,
      );
      if (owner !== generation) throw accountChanged();
      if (current.closureId === closureId) return;
    } else {
      const body = cancelClosureSchema.parse({
        closureId,
        submissionId: action.submissionId,
      });
      await requestJson(
        closurePath + "/cancel",
        successSchema,
        { method: "POST", body },
        identityId,
      );
    }
  } catch (error) {
    if (owner !== generation) return;
    if (
      error instanceof ApiError &&
      (error.status === 401 || error.status === 403)
    )
      return expire(
        "Recovery access ended. Sign in again to check whether you can still cancel closure.",
      );
    if (!(error instanceof ApiError) || ![404, 409].includes(error.status))
      throw error;
  }
  // Confirm live membership after cancellation or if another device changed it.
  if (owner === generation) await loadIdentity(++generation, false, identityId);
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
  closure: null,
  authError: null,

  login: async (provider) => {
    const attempt = ++generation;
    set({ authError: null });
    const result = await signInProvider(provider).catch((error) => {
      if (attempt === generation) trackOutcome("sign_in", "error");
      throw error;
    });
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
    logoutPending ??= {
      userId: get().user?.id ?? get().identityId ?? undefined,
    };
    openOrderDraft(null);
    set({
      status: "loading",
      user: null,
      identityId: null,
      closure: null,
      authError: null,
    });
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
    const { status, identityId } = get();
    const attempt = ++generation;
    set({
      status: "loading",
      user: null,
      identityId: null,
      closure: null,
      authError: null,
    });
    const expectedId =
      status === "offline" && identityId ? identityId : undefined;
    try {
      await clearPrivateData();
    } catch (error) {
      if (attempt === generation)
        set({
          status: "offline",
          identityId: expectedId ?? null,
          authError: error instanceof Error ? error.message : null,
        });
      return;
    }
    await loadIdentity(attempt, false, expectedId);
  },
}));

// Loading and temporary outages say nothing about who owns a saved draft.
useAuthStore.subscribe(({ status, user }, previous) => {
  if (
    status === previous.status &&
    user?.id === previous.user?.id &&
    user?.tenantId === previous.user?.tenantId
  )
    return;
  if (status === "signedIn") openOrderDraft(user);
  if (
    status === "signedOut" ||
    status === "membershipRequired" ||
    status === "tenantClosing"
  )
    openOrderDraft(null);
});

// Browser cookies are shared by tabs. Recheck on focus without discarding
// unsaved forms during a temporary outage or a normal return to the same user.
export function observeWebSession() {
  if (Platform.OS !== "web") return;
  function onFocus() {
    const state = useAuthStore.getState();
    if (state.closure) {
      void recoverTenant(state.closure.closureId, "check").catch(() => {
        /* A temporary outage leaves the recovery screen available. */
      });
      return;
    }
    if (!expectedUser(state)) return;
    void withSession((userId) =>
      requestJson("/api/users/me", userSchema, {}, userId),
    ).catch(() => {
      /* withSession already invalidates terminal errors. */
    });
  }
  window.addEventListener("focus", onFocus);
  return () => window.removeEventListener("focus", onFocus);
}
