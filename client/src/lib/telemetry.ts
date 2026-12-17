import { Platform } from "react-native";
import { sanitizeTelemetry, type TelemetryEvent } from "@sales-app/shared";
import { posthogSettings } from "../../posthog.config";
import type { createTelemetryClient } from "./telemetryClient";

type Outcome = Exclude<TelemetryEvent, { event: "app_error" }>;
let client: ReturnType<typeof createTelemetryClient> | undefined;

// Reporting is optional. Never wait for storage, remote config or delivery,
// and never log SDK failures (they may contain payloads or credentials).
export function startTelemetry() {
  if (
    __DEV__ ||
    client ||
    (Platform.OS === "web" && typeof window === "undefined")
  )
    return;
  const settings = posthogSettings();
  if (!settings) return;
  try {
    const { createTelemetryClient } =
      require("./telemetryClient") as typeof import("./telemetryClient");
    client = createTelemetryClient(settings.token, settings.host);
    void client.sdk.ready().catch(() => {
      client = undefined;
    });
    if (Platform.OS === "web") {
      window.addEventListener("error", ({ error }) =>
        reportError(error, "unexpected"),
      );
    }
  } catch {
    client = undefined;
  }
}

export function resetTelemetry() {
  try {
    client?.reset();
  } catch {
    client = undefined;
  }
}

export function trackOutcome(
  event: Outcome["event"],
  outcome: Outcome["outcome"],
) {
  if (!client) return;
  try {
    const safe = sanitizeTelemetry({ event, outcome });
    if (safe && safe.event !== "app_error")
      client.sdk.capture(safe.event, { outcome: safe.outcome });
  } catch {
    // Telemetry must never change a command's result.
  }
}

export function reportError(error: unknown, category: "render" | "unexpected") {
  try {
    client?.sdk.captureException(error, { category });
  } catch {
    // Keep the original error handler and retry action available.
  }
}
