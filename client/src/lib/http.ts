import {
  apiErrorSchema,
  MAX_VISIT_PHOTO_BYTES,
  z,
  type ApiError as ErrorBody,
} from "@sales-app/shared";
import { Platform } from "react-native";
import { randomUUID } from "expo-crypto";
import { API_BASE_URL } from "./constants";
import { getProviderCookie } from "./provider";

export interface RequestConfig {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
}

export class UnconfirmedCommandError extends Error {}

export class ApiError extends Error {
  readonly fields?: ErrorBody["fields"];
  readonly current?: unknown;
  readonly membership?: Extract<ErrorBody, { code: "MEMBERSHIP_REQUIRED" }>;
  readonly closing?: Extract<ErrorBody, { code: "TENANT_CLOSING" }>;

  constructor(
    readonly status: number,
    body: ErrorBody,
  ) {
    super(body.error);
    this.fields = body.fields;
    this.current = body.current;
    if ("code" in body) {
      if (body.code === "MEMBERSHIP_REQUIRED") this.membership = body;
      if (body.code === "TENANT_CLOSING") this.closing = body;
    }
  }
}

export function requestJson<S extends z.ZodTypeAny>(
  endpoint: string,
  schema: S,
  config?: RequestConfig,
  expectedUser?: string,
) {
  return request(endpoint, schema, config, expectedUser, (response) =>
    response.json(),
  );
}

// Native image decoders fetch directly. Browsers need an authenticated fetch
// to include the session cookie across the app and API origins.
export async function requestVisitPhoto(
  visitId: string,
  expectedUser: string,
  signal: AbortSignal,
) {
  const endpoint = `/api/visits/${visitId}/photo`;
  if (Platform.OS !== "web") {
    if (!API_BASE_URL) throw new Error("The server address is missing.");
    const cookie = await getProviderCookie();
    if (!cookie) throw new ApiError(401, { error: "Please sign in." });
    return {
      uri: API_BASE_URL + endpoint,
      // Glide logs its model key even with caching off. Use an unrelated
      // one-time value so diagnostics never identify a Visit or its URL.
      cacheKey: randomUUID(),
      headers: { Cookie: cookie, "X-Expected-User": expectedUser },
    };
  }
  return request(
    endpoint,
    z.instanceof(Blob),
    { signal },
    expectedUser,
    async (response) => {
      const blob = await response.blob();
      if (
        blob.type !== "image/jpeg" ||
        !blob.size ||
        blob.size > MAX_VISIT_PHOTO_BYTES
      )
        throw new SyntaxError();
      return blob;
    },
  );
}

async function request<S extends z.ZodTypeAny>(
  endpoint: string,
  schema: S,
  { method = "GET", body, signal }: RequestConfig = {},
  expectedUser: string | undefined,
  readSuccess: (response: Response) => Promise<unknown>,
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
    payload =
      response.status === 204
        ? undefined
        : response.ok
          ? await readSuccess(response)
          : await response.json();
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
  return parseApiResponse(response.status, payload, schema);
}

// Native binary uploads and fetch share the same error and session contracts.
export function parseApiResponse<S extends z.ZodTypeAny>(
  status: number,
  payload: unknown,
  schema: S,
): z.output<S> {
  const ok = status >= 200 && status < 300;
  const result = (ok ? schema : apiErrorSchema).safeParse(payload);
  if (!result.success) throw new Error("Invalid server response.");
  if (!ok) throw new ApiError(status, result.data);
  return result.data;
}
