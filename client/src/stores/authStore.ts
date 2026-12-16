import { create } from "zustand";
import {
  loginResponseSchema,
  logoutResponseSchema,
  tokenPairSchema,
  userSchema,
  type AuthState,
  type LoginResponse,
  type LoginInput,
  type RegisterBusinessInput,
  type RegisterSalesmanInput,
  type User,
} from "@sales-app/shared";
import { storage } from "../lib/storage";
import { ApiError, requestJson } from "../lib/http";
import { queryClient } from "../lib/queryClient";
import { useUIStore } from "./uiStore";

interface AuthStore {
  status: AuthState["status"];
  user: User | null;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterBusinessInput) => Promise<void>;
  registerSalesman: (input: RegisterSalesmanInput) => Promise<void>;
  logout: () => Promise<void>;
  hydrate: () => Promise<void>;
}

type Tokens = Omit<LoginResponse, "user">;
type Session = { tokens: Tokens; refreshing?: Promise<void> };
const storageKey = "sales.session";
let session: Session | null = null;
// Login, registration and hydration compete for one identity on this device.
let currentAttempt = 0;

function clearPrivateData() {
  queryClient.clear();
  useUIStore.getState().closeDrawer();
}

async function endSession() {
  currentAttempt++;
  session = null;
  useAuthStore.setState({ status: "signedOut", user: null });
  clearPrivateData();
  await storage.deleteItem(storageKey);
}

async function signIn(path: string, body: unknown) {
  const attempt = ++currentAttempt;
  const { user, ...tokens } = await requestJson(path, loginResponseSchema, {
    method: "POST",
    body,
  });
  if (attempt !== currentAttempt) return;
  await storage.setItem(storageKey, JSON.stringify(tokens));
  if (attempt !== currentAttempt) return;
  session = { tokens };
  clearPrivateData();
  useAuthStore.setState({ status: "signedIn", user });
}

async function refresh(owner: Session) {
  const tokens = await requestJson("/auth/refresh", tokenPairSchema, {
    method: "POST",
    body: { refreshToken: owner.tokens.refreshToken },
  });
  if (session !== owner) return;
  await storage.setItem(storageKey, JSON.stringify(tokens));
  owner.tokens = tokens;
}

function unauthorized(error: unknown) {
  return error instanceof ApiError && error.status === 401;
}

// The owner object changes on sign-in and logout. A late response from a
// previous account must never retry a command using the next account's token.
export async function withSession<T>(
  send: (token: string) => Promise<T>,
): Promise<T> {
  const owner = session;
  if (!owner) throw new ApiError(401, { error: "Please sign in." });
  const { tokens } = owner;

  let result: T;
  try {
    result = await send(tokens.accessToken);
  } catch (error) {
    if (!unauthorized(error) || session !== owner) throw error;
    try {
      if (tokens === owner.tokens) {
        owner.refreshing ??= refresh(owner).finally(() => {
          owner.refreshing = undefined;
        });
        await owner.refreshing;
      }
      if (session !== owner) throw error;
      result = await send(owner.tokens.accessToken);
    } catch (retryError) {
      if (unauthorized(retryError) && session === owner) await endSession();
      throw retryError;
    }
  }
  if (session !== owner) throw new Error("Account changed.");
  return result;
}

export const useAuthStore = create<AuthStore>((set) => ({
  status: "loading",
  user: null,
  login: (input) => signIn("/auth/login", input),
  register: (input) => signIn("/auth/register", input),
  registerSalesman: (input) => signIn("/auth/register-salesman", input),

  logout: async () => {
    const refreshToken = session?.tokens.refreshToken;
    await endSession();
    if (refreshToken) {
      // Local logout is immediate, even if the server is unreachable.
      void requestJson("/auth/logout", logoutResponseSchema, {
        method: "POST",
        body: { refreshToken },
      }).catch(() => {});
    }
  },

  hydrate: async () => {
    const attempt = ++currentAttempt;
    set({ status: "loading", user: null });
    try {
      const saved = await storage.getItem(storageKey);
      if (attempt !== currentAttempt) return;
      if (!saved) {
        session = null;
        set({ status: "signedOut" });
        return;
      }
      let tokens: Tokens;
      try {
        tokens = tokenPairSchema.parse(JSON.parse(saved));
      } catch {
        await endSession();
        return;
      }
      const owner = { tokens };
      session = owner;
      const user = await withSession((token) =>
        requestJson("/api/users/me", userSchema, {}, token),
      );
      if (attempt === currentAttempt) set({ status: "signedIn", user });
    } catch (error) {
      // A rejected refresh already cleared the session. Transport errors and
      // malformed server responses cannot establish access or revoke credentials.
      if (attempt === currentAttempt && !unauthorized(error))
        set({ status: "offline", user: null });
    }
  },
}));
