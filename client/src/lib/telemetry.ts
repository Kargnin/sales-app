import { requireNativeModule } from "expo";
import { randomUUID } from "expo-crypto";
import { Platform, type ErrorUtils } from "react-native";
import { telemetryRequestSchema, type TelemetryEvent } from "@sales-app/shared";
import { expo } from "../../app.json";
import { API_BASE_URL, FIREBASE_SETTINGS, UMAMI_ENABLED } from "./constants";

type Outcome = Exclude<TelemetryEvent, { event: "app_error" }>;
type ErrorKind = Extract<TelemetryEvent, { event: "app_error" }>["kind"];
type ExitHistory = {
  consume: (
    release: string | null,
  ) => Promise<Array<"AndroidRuntimeCrash" | "AndroidNativeCrash">>;
};

let endpoint: string | undefined;
let sessionSalt: string | undefined;

export function resetTelemetry() {
  sessionSalt = undefined;
}

// Keep only positions in release bundles. Hermes bytecode offsets are already
// zero-based. Browser source columns start at one. Never send the stack itself.
function positions(error: Error) {
  const frames = [];
  for (const line of error.stack?.split("\n") ?? []) {
    if (!/^\s*at |@https:\/\//.test(line)) continue;
    const match = line.match(
      /(?:^|[\/ (])(?:index\.android\.bundle|main\.jsbundle|entry-[a-f0-9]{32}\.(?:js|hbc)):(\d{1,8}):(\d{1,8})\)?$/,
    );
    if (!match) continue;
    const column = Number(match[2]) - (line.includes("address at ") ? 0 : 1);
    if (column >= 0) frames.push({ line: Number(match[1]), column });
    if (frames.length === 24) break;
  }
  return frames.length ? frames : undefined;
}

// This route has no identity or membership requirement. Never use the
// authenticated request helper or wait for reporting in a business workflow.
async function send(report: TelemetryEvent, error?: unknown) {
  if (!endpoint) return;
  try {
    const previousCrash =
      report.event === "app_error" &&
      (report.kind === "AndroidRuntimeCrash" ||
        report.kind === "AndroidNativeCrash");
    if (report.event === "app_error" && error instanceof Error)
      report.frames = positions(error);
    const input = telemetryRequestSchema.safeParse({
      platform: Platform.OS,
      salt: previousCrash ? randomUUID() : (sessionSalt ??= randomUUID()),
      report,
    });
    if (!input.success) return;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        keepalive: Platform.OS === "web",
        signal: controller.signal,
        body: JSON.stringify(input.data),
      });
    } finally {
      clearTimeout(timeout);
    }
  } catch {
    // Discard reporting failures without logging, retrying or queueing.
  }
}

export function trackOutcome(
  event: Outcome["event"],
  outcome: Outcome["outcome"],
) {
  void send({ event, outcome });
}

export function reportError(kind: ErrorKind, error?: unknown) {
  void send(
    {
      event: "app_error",
      component: "app",
      category: kind === "RenderError" ? "render" : "unexpected",
      release: expo.version,
      kind,
    },
    error,
  );
}

async function checkAndroidExits() {
  try {
    const history = requireNativeModule<ExitHistory>("SalesExitHistory");
    const crashes = await history.consume(endpoint ? expo.version : null);
    for (const kind of crashes) reportError(kind);
  } catch {
    // Android history is best effort and independent of JS error handling.
  }
}

function attachNativeHandlers() {
  const runtime = globalThis as typeof globalThis & {
    ErrorUtils: ErrorUtils;
    HermesInternal: {
      enablePromiseRejectionTracker(options: {
        allRejections: boolean;
        onUnhandled: (id: number, error: unknown) => void;
        onHandled: () => void;
      }): void;
    };
  };
  const previous = runtime.ErrorUtils.getGlobalHandler();
  runtime.ErrorUtils.setGlobalHandler((error, fatal) => {
    reportError("UnhandledError", error);
    previous(error, fatal);
  });
  runtime.HermesInternal.enablePromiseRejectionTracker({
    allRejections: true,
    onUnhandled: (_, error) => reportError("UnhandledRejection", error),
    onHandled: () => {},
  });
}

function relayUrl() {
  if (__DEV__ || !UMAMI_ENABLED || !API_BASE_URL) return;
  const { projectId, authHost, dbHost } = FIREBASE_SETTINGS;
  if (!projectId || projectId.startsWith("demo-") || authHost || dbHost) return;
  try {
    const origin = new URL(API_BASE_URL);
    if (origin.protocol === "https:" && origin.origin === API_BASE_URL)
      return origin.origin + "/api/telemetry";
  } catch {
    // No valid relay origin. Reporting stays disabled.
  }
}

export function startTelemetry() {
  if (endpoint || (Platform.OS === "web" && typeof window === "undefined"))
    return;
  endpoint = relayUrl();
  if (Platform.OS === "android") void checkAndroidExits();
  if (!endpoint) return;
  if (Platform.OS === "web") {
    window.addEventListener("error", ({ error }) =>
      reportError("UnhandledError", error),
    );
    window.addEventListener("unhandledrejection", ({ reason }) =>
      reportError("UnhandledRejection", reason),
    );
  } else {
    try {
      attachNativeHandlers();
    } catch {
      // A diagnostic hook must never prevent startup.
    }
  }
}
