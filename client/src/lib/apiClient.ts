import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import type { z } from "zod";
import { withSession } from "../stores/authStore";
import { ApiError, requestJson, type RequestConfig } from "./http";

export { ApiError };

export function apiClient<S extends z.ZodTypeAny>(
  endpoint: string,
  schema: S,
  config?: RequestConfig,
): Promise<z.output<S>> {
  return withSession((userId) => requestJson(endpoint, schema, config, userId));
}

export function setApiErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
) {
  if (error instanceof ApiError && error.fields) {
    const entries = Object.entries(error.fields);
    if (entries.length) {
      for (const [name, messages] of entries) {
        setError(name === "_form" ? "root" : (name as Path<T>), {
          message: messages.join(" "),
        });
      }
      return;
    }
  }
  setError("root", {
    message: error instanceof Error ? error.message : "Request failed.",
  });
}
