import { Platform } from "react-native";
import {
  PostHog,
  PostHogPersistedProperty,
  type PostHogOptions,
} from "posthog-react-native";
import { sanitizeTelemetry, z } from "@sales-app/shared";

// Keep bundle positions for symbolication. SDK frames may also contain URLs,
// function names, source, locals, messages or a chain of arbitrary causes.
const frame = z.object({
  lineno: z.number().int().nonnegative(),
  colno: z.number().int().nonnegative(),
  chunk_id: z.string().uuid().optional(),
});
const exception = z.object({
  stacktrace: z.object({ frames: z.array(z.unknown()) }).optional(),
});

const beforeSend: PostHogOptions["before_send"] = ({
  event,
  properties,
  timestamp,
  uuid,
}) => {
  const envelope = {
    event,
    timestamp,
    uuid,
    options: { process_person_profile: false },
  };
  const privacy = { $geoip_disable: true };
  if (event !== "$exception") {
    const safe = sanitizeTelemetry({ ...properties, event });
    if (!safe || safe.event === "app_error") return null;
    return { ...envelope, properties: { ...privacy, outcome: safe.outcome } };
  }

  const entries = properties?.$exception_list;
  if (!Array.isArray(entries)) return null;
  const first = exception.safeParse(entries[0]);
  if (!first.success) return null;
  const report = sanitizeTelemetry({
    event: "app_error",
    component: "app",
    category: properties?.category === "render" ? "render" : "unexpected",
  });
  if (report?.event !== "app_error") return null;
  const frames = first.data.stacktrace?.frames.slice(-24).flatMap((raw) => {
    const parsed = frame.safeParse(raw);
    return parsed.success
      ? [
          {
            platform: Platform.OS === "web" ? "web:javascript" : "hermes",
            ...parsed.data,
          },
        ]
      : [];
  });
  return {
    ...envelope,
    properties: {
      ...privacy,
      component: report.component,
      category: report.category,
      $exception_level:
        properties?.$exception_level === "fatal" ? "fatal" : "error",
      $exception_list: [
        {
          type: report.category === "render" ? "RenderError" : "UnhandledError",
          value: report.event,
          mechanism: { type: "generic", handled: report.category === "render" },
          ...(frames?.length && { stacktrace: { type: "raw", frames } }),
        },
      ],
    },
  };
};

// The SDK's event filter cannot redact a browser's HTTP Referer header.
class PrivatePostHog extends PostHog {
  override fetch(url: string, options: Parameters<PostHog["fetch"]>[1]) {
    const request = {
      ...options,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    } as const;
    return super.fetch(url, request);
  }
}

export function createTelemetryClient(token: string, host: string) {
  const web = Platform.OS === "web";
  const sdk = new PrivatePostHog(token, {
    host,
    before_send: beforeSend,
    personProfiles: "never",
    disableGeoip: true,
    captureAppLifecycleEvents: false,
    capturePushNotificationOpened: false,
    capturePushNotificationSubscriptions: false,
    enableSessionReplay: false,
    disableRemoteFeatureFlags: true,
    preloadFeatureFlags: false,
    setDefaultPersonProperties: false,
    disableSurveys: true,
    customAppProperties: {},
    logs: { beforeSend: () => null },
    errorTracking: {
      exceptionSteps: { enabled: false },
      autocapture: {
        uncaughtExceptions: !web,
        unhandledRejections: true,
        console: false,
        nativeCrashes: false, // Android has its own native beforeSend.
      },
    },
    persistence: web ? "memory" : "file",
    maxQueueSize: 100,
    flushAt: 1,
  });
  return {
    sdk,
    reset: () => sdk.reset([PostHogPersistedProperty.OptedOut]),
  };
}
