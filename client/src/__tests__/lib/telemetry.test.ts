import { Platform, type ErrorUtils } from "react-native";
import { telemetryRequestSchema } from "@sales-app/shared";
import { expo } from "../../../app.json";
import * as config from "../../lib/constants";
import { reportError, startTelemetry, trackOutcome } from "../../lib/telemetry";
import { useAuthStore } from "../../stores/authStore";
import { shopAdmin } from "../../test/shop-fixtures";

const mockConsume = jest.fn();
jest.mock("expo", () => ({
  requireNativeModule: () => ({ consume: mockConsume }),
}));
jest.mock("../../lib/constants", () => ({
  __esModule: true,
  API_BASE_URL: "https://api.test",
  UMAMI_ENABLED: true,
  FIREBASE_SETTINGS: {
    projectId: "hosted",
    authHost: undefined,
    dbHost: undefined,
  },
}));

const runtime = globalThis as typeof globalThis & {
  __DEV__: boolean;
  ErrorUtils: ErrorUtils;
  HermesInternal: unknown;
};
const original = {
  ErrorUtils: runtime.ErrorUtils,
  HermesInternal: runtime.HermesInternal,
  fetch: globalThis.fetch,
};
const post = jest.fn(
  async (_request: RequestInit) => new Response(null, { status: 204 }),
);
const endpoint = "https://api.test/api/telemetry";
const fetchMock = jest.fn(async (url, request) => {
  if (url === "https://api.test/api/users/me")
    return new Response(JSON.stringify(shopAdmin));
  return post(request);
});

beforeEach(() => {
  jest.replaceProperty(Platform, "OS", "android");
  mockConsume.mockResolvedValue([]);
  globalThis.fetch = fetchMock;
});
afterEach(() => {
  Object.assign(runtime, original);
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it("emits nothing on unconfigured, development, emulator or insecure builds", () => {
  startTelemetry();
  jest.replaceProperty(runtime, "__DEV__", false);
  const flag = jest.replaceProperty(config, "UMAMI_ENABLED", false);
  startTelemetry();
  flag.restore();
  const project = jest.replaceProperty(
    config.FIREBASE_SETTINGS,
    "projectId",
    "demo-local",
  );
  startTelemetry();
  project.restore();
  const db = jest.replaceProperty(
    config.FIREBASE_SETTINGS,
    "dbHost",
    "localhost",
  );
  startTelemetry();
  db.restore();
  jest.replaceProperty(config, "API_BASE_URL", "http://localhost:3001");
  startTelemetry();
  trackOutcome("sign_in", "success");
  reportError("RenderError", new Error("Private"));
  expect(fetchMock).not.toHaveBeenCalled();
  expect(mockConsume.mock.calls).toEqual(Array(5).fill([null]));
});

it("sends allowlisted reports, changes salt on logout and keeps working through reporting outages", async () => {
  jest.replaceProperty(runtime, "__DEV__", false);
  const prior = jest.fn();
  let handler: ReturnType<ErrorUtils["getGlobalHandler"]> = prior;
  const installTracker = jest.fn();
  runtime.ErrorUtils = {
    getGlobalHandler: () => handler,
    setGlobalHandler: (next) => {
      handler = next;
    },
  };
  runtime.HermesInternal = { enablePromiseRejectionTracker: installTracker };
  mockConsume.mockResolvedValueOnce([
    "AndroidRuntimeCrash",
    "AndroidNativeCrash",
  ]);
  startTelemetry();
  startTelemetry();
  await Promise.resolve();
  expect(mockConsume.mock.calls).toEqual([[expo.version]]);
  expect(post).toHaveBeenCalledTimes(2);

  // Leave the sign-in report pending while the app signs in and signs out.
  let release!: (value: Response) => void;
  post.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const auth = useAuthStore.getState;
  await auth().login("google");
  expect(auth().status).toBe("signedIn");
  const privateText =
    "private@example.org https://private.invalid/sign/token +919999999999 12.33,74.04 ₹594.25";
  const error = new Error(privateText);
  error.stack = [
    "Error: " + privateText,
    "    at private (address at index.android.bundle:1:9134)",
    "    at external (https://private.invalid/sign/token:45:774)",
  ].join("\n");
  post.mockRejectedValueOnce(error);
  reportError("RenderError", error);
  handler(error, true);
  expect(prior).toHaveBeenCalledWith(error, true);
  installTracker.mock.calls[0][0].onUnhandled(11, error);
  await auth().logout();
  expect(auth().status).toBe("signedOut");
  release(new Response(null, { status: 503 }));

  trackOutcome("order_submission", "rejected");
  trackOutcome("shop_review", privateText as "success");
  const requests = post.mock.calls.map(([request]) => {
    expect(request).toMatchObject({
      method: "POST",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    expect(request.headers).toEqual({ "Content-Type": "application/json" });
    const wire = JSON.parse(String(request.body));
    expect(wire).toEqual(telemetryRequestSchema.parse(wire));
    expect(wire.platform).toBe("android");
    return wire;
  });
  expect(
    fetchMock.mock.calls
      .filter(([url]) => url !== endpoint)
      .map(([url]) => url),
  ).toEqual(["https://api.test/api/users/me"]);
  expect(JSON.stringify(requests)).not.toMatch(
    /private|token|919999999999|12\.33|594\.25|@|https:|owner|tenantId|shopId/i,
  );

  const crash = {
    event: "app_error",
    component: "app",
    release: expo.version,
    category: "unexpected",
  };
  const frames = [{ line: 1, column: 9134 }];
  expect(requests.map(({ report }) => report)).toEqual([
    { ...crash, kind: "AndroidRuntimeCrash" },
    { ...crash, kind: "AndroidNativeCrash" },
    { event: "sign_in", outcome: "success" },
    { ...crash, category: "render", kind: "RenderError", frames },
    { ...crash, kind: "UnhandledError", frames },
    { ...crash, kind: "UnhandledRejection", frames },
    { event: "order_submission", outcome: "rejected" },
  ]);
  expect(new Set(requests.map(({ salt }) => salt)).size).toBe(4);
  expect(new Set(requests.slice(2, 6).map(({ salt }) => salt)).size).toBe(1);
  expect(requests[6].salt).not.toBe(requests[2].salt);
});
