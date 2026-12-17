import { Platform } from "react-native";
import { createTelemetryClient } from "../../lib/telemetryClient";
import { posthogSettings } from "../../../posthog.config";

const originalFetch = globalThis.fetch;
const { gunzipSync } = require("node:zlib");

afterEach(() => {
  jest.restoreAllMocks();
  globalThis.fetch = originalFetch;
});

it("stays off without a public project token and cloud region, or on a local project", () => {
  const settings = {
    host: "https://eu.i.posthog.com",
    token: "phc_test",
    project: "hosted",
    authEmulator: "",
    firestoreEmulator: "",
  };
  expect(posthogSettings(settings)).toBeTruthy();
  expect(posthogSettings({ ...settings, token: "" })).toBeNull();
  expect(posthogSettings({ ...settings, token: "phx_private" })).toBeNull();
  expect(posthogSettings({ ...settings, project: "demo-local" })).toBeNull();
  expect(
    posthogSettings({ ...settings, host: "https://other.invalid" }),
  ).toBeNull();
  expect(
    posthogSettings({ ...settings, firestoreEmulator: "127.0.0.1" }),
  ).toBeNull();
});

// Exercise the actual SDK's serialization and transport. No hosted key or
// endpoint, real crash, provider traffic or device data is required.
it("sends only approved outcomes and scrubbed reports and resets the anonymous identity", async () => {
  jest.replaceProperty(Platform, "OS", "web");
  const transport = jest.fn(
    async (_url: string, options?: RequestInit) =>
      new Response(
        JSON.stringify(
          options?.method === "POST"
            ? { results: {} }
            : {
                hasFeatureFlags: true,
                sessionRecording: { enabled: true },
                errorTracking: { autocaptureExceptions: true },
              },
        ),
      ),
  );
  globalThis.fetch = transport as typeof fetch;
  const { sdk, reset } = createTelemetryClient("phc_test", "http://127.0.0.1");
  await sdk.ready();
  try {
    const secret =
      "private@example.org https://private.invalid/sign/token +919999999999 12.33,74.04 ₹594.25";
    sdk.register({
      tenantId: secret,
      $current_url: secret,
      $device_id: secret,
    });
    sdk.capture("private", { outcome: "success" });
    sdk.capture("sign_in", { outcome: secret });
    sdk.capture("shop_review", {
      outcome: "success",
      reason: secret,
      $set: { secret },
    });
    const error = new Error(secret);
    error.stack =
      "Error: " +
      secret +
      "\n    at Private (https://private.invalid/signed.js:12:34)";
    sdk.captureException(error, {
      category: "render",
      $exception_steps: [{ secret }],
    });
    await sdk.flush();
    reset();
    sdk.capture("order_submission", { outcome: "rejected", shop: secret });
    await sdk.flush();
    sdk.optOut();
    reset();
    expect(sdk.optedOut).toBe(true);
    sdk.capture("sign_in", { outcome: "success" });
    await sdk.flush();

    const events = transport.mock.calls.flatMap(([url, request]) => {
      expect(url.startsWith("http://127.0.0.1/")).toBe(true);
      expect(request).toMatchObject({
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      expect(JSON.stringify(request?.headers)).not.toContain("private");
      if (request?.method !== "POST") return [];
      expect(url).toMatch(/\/i\/v1\/analytics\/events/);
      const body =
        typeof request.body === "string"
          ? request.body
          : gunzipSync(request.body as Uint8Array).toString();
      expect(body).not.toMatch(/private|token|919999999999|12\.33|594\.25/i);
      return JSON.parse(body).batch;
    });
    expect(events.map(({ event }) => event)).toEqual([
      "shop_review",
      "$exception",
      "order_submission",
    ]);
    expect(events[0].properties).toEqual({
      outcome: "success",
      $geoip_disable: true,
    });
    expect(events[1].properties).toEqual({
      component: "app",
      category: "render",
      $geoip_disable: true,
      $exception_level: "error",
      $exception_list: [
        {
          type: "RenderError",
          value: "app_error",
          mechanism: { type: "generic", handled: true },
          stacktrace: {
            type: "raw",
            frames: [{ platform: "web:javascript", lineno: 12, colno: 34 }],
          },
        },
      ],
    });
    expect(events[2].properties).toEqual({
      outcome: "rejected",
      $geoip_disable: true,
    });
    expect(events[0].distinct_id).toBe(events[1].distinct_id);
    expect(events[0].distinct_id).not.toBe(events[2].distinct_id);
    for (const event of events) {
      expect(event.options).toEqual({ process_person_profile: false });
      expect(event.distinct_id).toMatch(/^[0-9a-f-]{36}$/);
      expect(event.session_id).toBeUndefined();
    }
  } finally {
    await sdk.shutdown();
  }
});
