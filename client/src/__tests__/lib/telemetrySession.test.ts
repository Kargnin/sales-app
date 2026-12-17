import { Platform, type ErrorUtils } from "react-native";
import { waitFor } from "@testing-library/react-native";
import * as transport from "../../lib/telemetryClient";
import { startTelemetry, reportError } from "../../lib/telemetry";
import { useAuthStore } from "../../stores/authStore";
import { shopAdmin } from "../../test/shop-fixtures";

jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("../../../posthog.config", () => ({
  posthogSettings: () => ({ token: "phc_test", host: "http://127.0.0.1" }),
}));

it("keeps sign-in and logout usable through a stalled SDK request and a reporting failure", async () => {
  const originalFetch = globalThis.fetch;
  const initialize = jest.spyOn(transport, "createTelemetryClient");
  const runtime = globalThis as typeof globalThis & {
    __DEV__: boolean;
    ErrorUtils: ErrorUtils;
    HermesInternal: unknown;
  };
  const previous = {
    ErrorUtils: runtime.ErrorUtils,
    HermesInternal: runtime.HermesInternal,
  };
  const forwarded = jest.fn();
  let handler: ReturnType<ErrorUtils["getGlobalHandler"]> = forwarded;
  runtime.ErrorUtils = {
    getGlobalHandler: () => handler,
    setGlobalHandler: (next) => {
      handler = next;
    },
  };
  runtime.HermesInternal = {
    hasPromise: () => true,
    enablePromiseRejectionTracker: jest.fn(),
  };
  jest.replaceProperty(Platform, "OS", "android");
  const posts: string[] = [];
  let release!: () => void;
  const outage = new Promise<void>((resolve) => {
    release = resolve;
  });
  globalThis.fetch = async (url, init) => {
    if (String(url) === "https://api.test/api/users/me")
      return new Response(JSON.stringify(shopAdmin));
    if (!String(url).startsWith("http://127.0.0.1/"))
      throw new Error("Unexpected host");
    if (init?.method !== "POST")
      return new Response(
        JSON.stringify({ errorTracking: { autocaptureExceptions: true } }),
      );
    posts.push(String(init.body));
    await outage;
    return new Response(JSON.stringify({ results: {} }));
  };
  try {
    startTelemetry();
    expect(initialize).not.toHaveBeenCalled();
    jest.replaceProperty(runtime, "__DEV__", false);
    startTelemetry();
    startTelemetry();
    expect(initialize).toHaveBeenCalledTimes(1);
    const { sdk } = initialize.mock.results[0].value as ReturnType<
      typeof transport.createTelemetryClient
    >;
    await sdk.ready();
    const auth = useAuthStore.getState;
    await auth().login("google");
    await waitFor(() => expect(posts).toHaveLength(1));
    const id = sdk.getDistinctId();
    expect(auth().status).toBe("signedIn");
    expect(posts[0]).toContain("sign_in");
    expect(posts[0]).not.toContain(shopAdmin.email);
    await auth().logout();
    expect(auth().status).toBe("signedOut");
    expect(sdk.getDistinctId()).not.toBe(id);
    release();
    await sdk.flush();

    const error = new Error("secret@example.com");
    handler(error, true);
    await waitFor(() => expect(forwarded).toHaveBeenCalledWith(error, true));
    await sdk.flush();
    expect(posts[1]).toContain("$exception");
    expect(posts[1]).toContain("fatal");
    expect(posts[1]).not.toContain("secret");
    jest.spyOn(sdk, "capture").mockImplementation(() => {
      throw error;
    });
    jest.spyOn(sdk, "captureException").mockImplementation(() => {
      throw error;
    });
    expect(() => reportError(error, "render")).not.toThrow();
    await auth().login("google");
    expect(auth().status).toBe("signedIn");
    jest.spyOn(sdk, "reset").mockImplementation(() => {
      throw error;
    });
    await auth().logout();
    expect(auth().status).toBe("signedOut");
  } finally {
    release();
    await initialize.mock.results[0]?.value?.sdk.shutdown();
    Object.assign(runtime, previous);
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  }
});
