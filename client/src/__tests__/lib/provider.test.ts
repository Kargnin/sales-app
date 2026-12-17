import { Platform } from "react-native";
import {
  getProviderCookie,
  signInProvider,
  signOutProvider,
} from "../../lib/provider";
import { storageAdapter } from "@better-auth/expo/client";
import { createAuthClient } from "better-auth/react";

jest.unmock("../../lib/provider");
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("better-auth/react", () => ({
  createAuthClient: jest.fn(() => ({
    getCookie: jest.fn(),
    signIn: { social: jest.fn() },
    signOut: jest.fn(),
  })),
}));
jest.mock("@better-auth/expo/client", () => ({
  expoClient: jest.fn((options) => options),
  storageAdapter: jest.fn(),
}));
jest.mock("expo-secure-store", () => ({}));

const client = jest.mocked(createAuthClient).mock.results[0].value;
const callbackURL = "bmstudiosales://auth/callback";

it.each(["google", "apple"] as const)(
  "uses the registered callback and SecureStore cookie with %s",
  async (provider) => {
    client.signIn.social.mockResolvedValue({ error: null });
    client.getCookie.mockResolvedValue(
      "__Secure-better-auth.session_token=test",
    );
    await expect(signInProvider(provider)).resolves.toBe("complete");
    expect(client.signIn.social).toHaveBeenCalledWith({
      provider,
      callbackURL,
      errorCallbackURL: callbackURL,
    });
    expect(await getProviderCookie()).toContain(
      "better-auth.session_token=test",
    );
  },
);

it("shows cancellation when the provider browser returns without a session", async () => {
  client.signIn.social.mockResolvedValue({ error: null });
  client.getCookie.mockResolvedValue("better-auth.oauth_state=test");
  await expect(signInProvider("apple")).rejects.toThrow("cancelled");
});

it("does not expose SDK diagnostics when provider login fails", async () => {
  client.signIn.social.mockRejectedValue(new Error("private error"));
  await expect(signInProvider("google")).rejects.toThrow(
    "Check your connection",
  );
});

it("hides secure storage diagnostics during sign-in and authenticated requests", async () => {
  client.signIn.social.mockResolvedValue({ error: null });
  client.getCookie.mockRejectedValue(new Error("private storage diagnostics"));
  await expect(signInProvider("apple")).rejects.toThrow(
    "Couldn’t read your sign-in",
  );
  await expect(getProviderCookie()).rejects.toThrow(
    "Couldn’t read your sign-in",
  );
});

it("keeps the same native session cookie for retry until sign-out is acknowledged", async () => {
  const original = globalThis.fetch;
  const send = jest
    .fn()
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce(new Response(JSON.stringify({ success: true })));
  globalThis.fetch = send;
  const setItemAsync = jest.fn();
  (storageAdapter as jest.Mock).mockReturnValue({ setItemAsync });
  const cookie = "__Secure-better-auth.session_token=original";
  client.getCookie.mockResolvedValue(cookie);
  try {
    await expect(signOutProvider("owner")).rejects.toThrow("Offline");
    expect(setItemAsync).not.toHaveBeenCalled();
    await signOutProvider("owner");
    expect(send).toHaveBeenCalledTimes(2);
    for (const [, options] of send.mock.calls) {
      expect(options.headers).toMatchObject({
        Cookie: cookie,
        "expo-origin": "bmstudiosales://",
        "X-Expected-User": "owner",
      });
    }
    expect(setItemAsync).toHaveBeenCalledWith("bmstudiosales_cookie", "{}");
  } finally {
    globalThis.fetch = original;
  }
});

it("returns to the current web origin without reading native cookies", async () => {
  const os = Platform.OS;
  const location = window.location;
  try {
    Platform.OS = "web";
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { origin: "https://sales.test" },
    });
    client.signIn.social.mockResolvedValue({ error: null });
    await expect(signInProvider("google")).resolves.toBe("redirect");
    expect(client.signIn.social).toHaveBeenCalledWith({
      provider: "google",
      callbackURL: "https://sales.test/auth/callback",
      errorCallbackURL: "https://sales.test/auth/callback",
    });
    expect(await getProviderCookie()).toBeUndefined();
  } finally {
    Platform.OS = os;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: location,
    });
  }
});
