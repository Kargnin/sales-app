import { expoClient, storageAdapter } from "@better-auth/expo/client";
import { createAuthClient } from "better-auth/react";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { successSchema, type authProviderSchema } from "@sales-app/shared";
import type { z } from "zod";
import { expo } from "../../app.json";
import { API_BASE_URL } from "./constants";

const { scheme } = expo;

const client = createAuthClient({
  baseURL: API_BASE_URL,
  fetchOptions: { timeout: 20_000 },
  plugins: [
    expoClient({
      scheme,
      storagePrefix: scheme,
      storage: SecureStore,
      disableCache: true,
    }),
  ],
});

export async function getProviderCookie() {
  if (Platform.OS === "web") return;
  try {
    return await client.getCookie();
  } catch {
    throw new Error("Couldn’t read your sign-in on this device. Try again.");
  }
}

// A server-rejected session cannot grant access on this device again.
export async function clearProviderCookie() {
  if (Platform.OS !== "web")
    await storageAdapter(SecureStore).setItemAsync(`${scheme}_cookie`, "{}");
}

export async function signInProvider(
  provider: z.infer<typeof authProviderSchema>,
) {
  if (!API_BASE_URL) throw new Error("The server address is missing.");
  const web = Platform.OS === "web";
  const callbackURL = web
    ? `${window.location.origin}/auth/callback`
    : `${scheme}://auth/callback`;
  const result = await client.signIn
    .social({
      provider,
      callbackURL,
      errorCallbackURL: callbackURL,
    })
    .catch(() => {
      throw new Error(
        "Couldn’t start sign-in. Check your connection and try again.",
      );
    });
  if (result.error) throw new Error("Sign-in failed. Please try again.");
  if (web) return "redirect";
  // Expo's browser plugin returns normally on cancel, without a session cookie.
  if (!(await getProviderCookie())?.includes("better-auth.session_token=")) {
    throw new Error(
      "Sign-in was cancelled or couldn’t be completed. Please try again.",
    );
  }
  return "complete";
}

export async function signOutProvider(expectedUser?: string) {
  if (!API_BASE_URL) throw new Error("The server address is missing.");
  // The Expo plugin clears SecureStore before posting sign-out. Send the
  // original cookie to Better Auth until the server confirms revocation.
  const cookie = await getProviderCookie();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`${API_BASE_URL}/api/auth/sign-out`, {
      method: "POST",
      body: "{}",
      credentials: cookie === undefined ? "include" : "omit",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(expectedUser && { "X-Expected-User": expectedUser }),
        ...(cookie !== undefined && {
          Cookie: cookie,
          "expo-origin": `${scheme}://`,
        }),
      },
    });
    if (
      response.status !== 401 &&
      (!response.ok || !successSchema.safeParse(await response.json()).success)
    ) {
      throw new Error("The server could not confirm sign-out.");
    }
    await clearProviderCookie();
  } finally {
    clearTimeout(timeout);
  }
}
