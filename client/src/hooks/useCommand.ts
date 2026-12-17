import { useRef } from "react";
import { hashKey, onlineManager } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import type { z } from "zod";
import { apiClient, ApiError } from "../lib/apiClient";
import { UnconfirmedCommandError } from "../lib/http";
import { useAuthStore } from "../stores/authStore";
import type { usePrivateKey } from "./usePrivateKey";

type Attempt = {
  intent: string;
  submissionId: string;
  pending?: Promise<unknown>;
};

// One in-memory attempt per form. An explicit retry lets the server check the
// receipt atomically before doing any work. Never persist or replay requests.
export function useCommand(scope: ReturnType<typeof usePrivateKey>) {
  const attempt = useRef<Attempt | null>(null);

  return async function submit<S extends z.ZodTypeAny>(
    endpoint: string,
    schema: S,
    { method, body }: { method: "POST" | "PATCH"; body: object },
  ): Promise<z.output<S>> {
    const { user } = useAuthStore.getState();
    if (!user || user.tenantId !== scope[0] || user.id !== scope[1])
      throw new Error("Account changed. Please try again.");
    const intent = hashKey([...scope, method, endpoint, body]);
    if (attempt.current?.pending) {
      if (attempt.current.intent !== intent)
        throw new Error("Wait for the current request to finish.");
      return attempt.current.pending as Promise<z.output<S>>;
    }
    if (!onlineManager.isOnline())
      throw new Error("Check your connection and try again.");

    if (attempt.current?.intent !== intent) {
      attempt.current = { intent, submissionId: randomUUID() };
    }
    const current = attempt.current;
    const request = apiClient(endpoint, schema, {
      method,
      body: { ...body, submissionId: current.submissionId },
    }).then(
      (result) => {
        attempt.current = null;
        return result;
      },
      (error) => {
        current.pending = undefined;
        if (error instanceof ApiError && error.status < 500) {
          // An expired or replaced invitation requires a new issuance.
          if (error.status === 410) attempt.current = null;
          throw error;
        }
        throw new UnconfirmedCommandError(
          "Couldn’t confirm the result. Check your connection and submit the same details again.",
        );
      },
    );
    current.pending = request;
    return request;
  };
}
