import { apiErrorSchema, type ApiError as ErrorBody } from "@sales-app/shared";
import type { z } from "zod";
import { API_BASE_URL } from "./constants";
import { getProviderCookie } from "./provider";

export interface RequestConfig {
  method?: "GET" | "POST" | "PATCH";
  body?: unknown;
  signal?: AbortSignal;
}

export class ApiError extends Error {
  readonly fields?: ErrorBody["fields"];
  readonly current?: unknown;
  readonly membership?: Extract<ErrorBody, { code: "MEMBERSHIP_REQUIRED" }>;

  constructor(
    readonly status: number,
    body: ErrorBody,
  ) {
    super(body.error);
    this.fields = body.fields;
    this.current = body.current;
    if ("code" in body && body.code === "MEMBERSHIP_REQUIRED") {
      this.membership = body;
    }
  }
}

export async function requestJson<S extends z.ZodTypeAny>(
  endpoint: string,
  schema: S,
  { method = "GET", body, signal }: RequestConfig = {},
  expectedUser?: string,
): Promise<z.output<S>> {
  if (!API_BASE_URL) throw new Error("The server address is missing.");
  const cookie = await getProviderCookie();
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort);
  const timeout = setTimeout(abort, 20_000);
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method,
      credentials: cookie === undefined ? "include" : "omit",
      headers: {
        "Content-Type": "application/json",
        ...(cookie && { Cookie: cookie }),
        ...(expectedUser && { "X-Expected-User": expectedUser }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    payload = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof SyntaxError)
      throw new Error("Invalid server response.");
    throw new Error(
      "Unable to reach the server. Check your connection and retry.",
    );
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
  const result = (response.ok ? schema : apiErrorSchema).safeParse(payload);
  if (!result.success) throw new Error("Invalid server response.");
  if (!response.ok) throw new ApiError(response.status, result.data);
  return result.data;
}
