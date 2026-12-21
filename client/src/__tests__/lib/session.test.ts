import { successSchema, teamSchema, type User } from "@sales-app/shared";
import { apiClient, setApiErrors, ApiError } from "../../lib/apiClient";
import { queryClient } from "../../lib/queryClient";
import {
  clearProviderCookie,
  getProviderCookie,
  signInProvider,
  signOutProvider,
} from "../../lib/provider";
import { closeFirebaseReads } from "../../lib/firebaseReads";
import { Platform } from "react-native";
import { waitFor } from "@testing-library/react-native";
import { observeWebSession, useAuthStore } from "../../stores/authStore";

jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));

const auth = useAuthStore.getState;
const user: User = {
  id: "e2fdaca2-cde5-485a-a7ff-4ee2ac705766",
  tenantId: "6df88275-1db1-4801-9da5-ee4b33e3ffb7",
  email: "admin@example.com",
  phone: null,
  role: "admin",
  username: "Owner",
  tenantName: "Store",
  status: "active",
  createdAt: "2026-11-01T12:20:00.000Z",
};
const next = {
  ...user,
  id: "00040eba-4b15-46f9-a616-349361fe37c1",
  tenantId: "63fef43a-6ad7-477b-aa71-b61e5c74f1d2",
};
const key = [user.tenantId, user.id, "orders"];
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
const expired = () => response({ error: "Expired" }, 401);
const fetchMock = jest.fn();
const originalFetch = globalThis.fetch;

beforeEach(() => {
  globalThis.fetch = fetchMock;
});
afterEach(async () => {
  await auth().logout();
  fetchMock.mockReset();
  jest.clearAllMocks();
  globalThis.fetch = originalFetch;
});

async function hydrate() {
  fetchMock.mockResolvedValueOnce(response(user));
  await auth().hydrate();
  expect(auth().status).toBe("signedIn");
  jest.clearAllMocks();
}

it("allows retry after session cleanup fails and never exposes storage diagnostics", async () => {
  jest
    .mocked(closeFirebaseReads)
    .mockRejectedValueOnce(new Error("private SDK error"));
  await auth().hydrate();
  expect(auth()).toMatchObject({
    status: "offline",
    user: null,
    authError: expect.stringContaining("Couldn’t close the previous session"),
  });
  expect(fetchMock).not.toHaveBeenCalled();
  fetchMock.mockResolvedValueOnce(expired());
  jest
    .mocked(clearProviderCookie)
    .mockRejectedValueOnce(new Error("private cookie diagnostics"));
  await auth().hydrate();
  expect(auth()).toMatchObject({
    status: "signedOut",
    user: null,
    authError: "Couldn’t clear the previous sign-in on this device.",
  });
  await hydrate();
});

it("preserves the provider cookie on transport failure and retries without a new sign-in", async () => {
  fetchMock.mockRejectedValueOnce(new TypeError("Network error"));
  await auth().hydrate();
  expect(auth()).toMatchObject({ status: "offline", user: null });
  expect(clearProviderCookie).not.toHaveBeenCalled();
  expect(signOutProvider).not.toHaveBeenCalled();
  fetchMock.mockResolvedValueOnce(response(user));
  await auth().hydrate();
  expect(auth()).toMatchObject({ status: "signedIn", user });
  expect(signInProvider).not.toHaveBeenCalled();
});

it.each(["google", "apple"] as const)(
  "loads membership after %s sign-in and sends the native cookie, not a bearer token",
  async (provider) => {
    fetchMock.mockResolvedValueOnce(response(user));
    await auth().login(provider);
    expect(signInProvider).toHaveBeenCalledWith(provider);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.test/api/users/me",
      expect.objectContaining({
        credentials: "omit",
        headers: {
          "Content-Type": "application/json",
          Cookie: "better-auth.session_token=test",
        },
      }),
    );
    expect(auth().user).toEqual(user);
  },
);

it("uses the browser cookie jar on web", async () => {
  jest.mocked(getProviderCookie).mockResolvedValueOnce(undefined);
  fetchMock.mockResolvedValueOnce(response(user));
  await auth().hydrate();
  expect(fetchMock).toHaveBeenCalledWith(
    "https://api.test/api/users/me",
    expect.objectContaining({
      credentials: "include",
      headers: { "Content-Type": "application/json" },
    }),
  );
});

it("does not assume a session before the web callback", async () => {
  jest.mocked(signInProvider).mockResolvedValueOnce("redirect");
  await auth().login("google");
  expect(fetchMock).not.toHaveBeenCalled();
  expect(auth().user).toBeNull();
});

it("allows a cancelled provider flow to be retried", async () => {
  jest.mocked(signInProvider).mockRejectedValueOnce(new Error("Cancelled"));
  await expect(auth().login("apple")).rejects.toThrow("Cancelled");
  expect(fetchMock).not.toHaveBeenCalled();
  fetchMock.mockResolvedValueOnce(response(user));
  await auth().login("apple");
  expect(auth().user).toEqual(user);
});

it("registers with a verified identity and no client-controlled role or email", async () => {
  fetchMock
    .mockResolvedValueOnce(
      response(
        {
          error: "Membership required",
          code: "MEMBERSHIP_REQUIRED",
          identityId: user.id,
        },
        403,
      ),
    )
    .mockResolvedValueOnce(response(user, 201));
  await auth().login("google");
  expect(auth()).toMatchObject({
    status: "membershipRequired",
    user: null,
    identityId: user.id,
  });
  const input = { businessName: "Business", username: "Owner" };
  await auth().register(input);
  expect(fetchMock).toHaveBeenLastCalledWith(
    "https://api.test/auth/register",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify(input),
      headers: expect.objectContaining({ "X-Expected-User": user.id }),
    }),
  );
  expect(auth()).toMatchObject({ status: "signedIn", user });
});

const membershipRequired = () =>
  response(
    {
      error: "Membership required",
      code: "MEMBERSHIP_REQUIRED",
      identityId: user.id,
    },
    403,
  );

it("checks the verified membership after a lost signup receipt before another business can be created", async () => {
  fetchMock
    .mockResolvedValueOnce(membershipRequired())
    .mockRejectedValueOnce(new Error("lost receipt"))
    .mockResolvedValueOnce(response(user));
  await auth().hydrate();
  const input = { businessName: "Business", username: "Owner" };
  const first = auth().register(input);
  const duplicate = auth().register(input);
  await expect(first).rejects.toThrow(/connection/);
  await expect(duplicate).rejects.toThrow(/connection/);
  expect(auth().status).toBe("membershipRequired");
  await auth().register(input);
  expect(fetchMock.mock.calls.map(([, options]) => options.method)).toEqual([
    "GET",
    "POST",
    "GET",
  ]);
  expect(fetchMock).toHaveBeenLastCalledWith(
    "https://api.test/api/users/me",
    expect.objectContaining({
      headers: expect.objectContaining({ "X-Expected-User": user.id }),
    }),
  );
  expect(auth().user).toEqual(user);
});

it("rechecks membership when an invitation was accepted during a retry", async () => {
  const salesman = { ...user, role: "salesman" };
  fetchMock
    .mockResolvedValueOnce(membershipRequired())
    .mockRejectedValueOnce(new Error("lost receipt"))
    .mockResolvedValueOnce(membershipRequired())
    .mockResolvedValueOnce(
      response({ error: "Invitation is no longer available" }, 410),
    )
    .mockResolvedValueOnce(response(salesman));
  await auth().hydrate();
  const input = { token: "a".repeat(43), username: "rep" };
  await expect(auth().registerSalesman(input)).rejects.toThrow(/connection/);
  await auth().registerSalesman(input);
  expect(fetchMock.mock.calls.map(([, options]) => options.method)).toEqual([
    "GET",
    "POST",
    "GET",
    "POST",
    "GET",
  ]);
  expect(auth().user).toEqual(salesman);
});

it("refuses a web signup after the verified cookie changed before membership", async () => {
  jest
    .mocked(getProviderCookie)
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(undefined);
  fetchMock
    .mockResolvedValueOnce(
      response(
        {
          error: "Membership required",
          code: "MEMBERSHIP_REQUIRED",
          identityId: user.id,
        },
        403,
      ),
    )
    .mockResolvedValueOnce(expired());
  await auth().hydrate();
  await expect(
    auth().register({ username: "Owner", businessName: "Business" }),
  ).rejects.toMatchObject({ status: 401 });
  expect(fetchMock).toHaveBeenLastCalledWith(
    "https://api.test/auth/register",
    expect.objectContaining({
      credentials: "include",
      headers: expect.objectContaining({ "X-Expected-User": user.id }),
    }),
  );
  expect(auth()).toMatchObject({
    status: "signedOut",
    user: null,
    identityId: null,
  });
});

it("retains the verified identity on sign-out retries even before membership", async () => {
  fetchMock.mockResolvedValueOnce(
    response(
      {
        error: "Membership required",
        code: "MEMBERSHIP_REQUIRED",
        identityId: user.id,
      },
      403,
    ),
  );
  await auth().hydrate();
  jest.mocked(signOutProvider).mockRejectedValueOnce(new Error("Offline"));
  await auth().logout();
  expect(auth().status).toBe("offline");
  await auth().hydrate();
  expect(signOutProvider).toHaveBeenNthCalledWith(1, user.id);
  expect(signOutProvider).toHaveBeenNthCalledWith(2, user.id);
  expect(auth()).toMatchObject({
    status: "signedOut",
    user: null,
    identityId: null,
  });
});

it("clears both access paths once for concurrent rejected sessions", async () => {
  await hydrate();
  queryClient.setQueryData(key, ["private"]);
  fetchMock.mockImplementation(() => Promise.resolve(expired()));
  const requests = await Promise.allSettled([
    apiClient("/api/a", successSchema),
    apiClient("/api/b", successSchema),
  ]);
  expect(requests.map((request) => request.status)).toEqual([
    "rejected",
    "rejected",
  ]);
  expect(closeFirebaseReads).toHaveBeenCalledTimes(1);
  expect(clearProviderCookie).toHaveBeenCalledTimes(1);
  expect(auth()).toMatchObject({ status: "signedOut", user: null });
  expect(queryClient.getQueryData(key)).toBeUndefined();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("does not treat a forbidden response or malformed payload as a logout", async () => {
  await hydrate();
  fetchMock
    .mockResolvedValueOnce(response({ error: "Forbidden" }, 403))
    .mockResolvedValueOnce(response({ salesmen: [] }));
  await expect(apiClient("/api/users", teamSchema)).rejects.toMatchObject({
    status: 403,
  });
  await expect(apiClient("/api/users", teamSchema)).rejects.toThrow(
    "Invalid server response",
  );
  expect(auth().status).toBe("signedIn");
  expect(clearProviderCookie).not.toHaveBeenCalled();
});

it("preserves dotted server validation errors and a form-level message", async () => {
  await hydrate();
  const fields = {
    "items.0.quantity": ["Only whole numbers"],
    _form: ["Check the quantity"],
  };
  fetchMock.mockResolvedValueOnce(
    response({ error: "Validation failed", fields }, 400),
  );
  const error = await apiClient("/api/orders", successSchema, {
    method: "POST",
    body: {},
  }).catch((reason) => reason);
  expect(error).toBeInstanceOf(ApiError);
  const setError = jest.fn();
  setApiErrors(error, setError);
  expect(setError).toHaveBeenCalledWith("items.0.quantity", {
    message: "Only whole numbers",
  });
  expect(setError).toHaveBeenCalledWith("root", {
    message: "Check the quantity",
  });
});

it("hides private content and retries failed sign-out before restoring access", async () => {
  await hydrate();
  queryClient.setQueryData(key, ["private"]);
  jest
    .mocked(signOutProvider)
    .mockRejectedValueOnce(new Error("Network error"));
  await auth().logout();
  expect(auth()).toMatchObject({ status: "offline", user: null });
  expect(closeFirebaseReads).toHaveBeenCalled();
  expect(queryClient.getQueryData(key)).toBeUndefined();
  await auth().hydrate();
  expect(signOutProvider).toHaveBeenCalledTimes(2);
  expect(signOutProvider).toHaveBeenNthCalledWith(1, user.id);
  expect(signOutProvider).toHaveBeenNthCalledWith(2, user.id);
  expect(auth().status).toBe("signedOut");
  expect(fetchMock).not.toHaveBeenCalled();
  expect(queryClient.getDefaultOptions().mutations).toMatchObject({
    networkMode: "always",
    retry: false,
  });
});

function pendingResponse() {
  let release!: (value: Response) => void;
  let started!: () => void;
  const sent = new Promise<void>((resolve) => {
    started = resolve;
  });
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  fetchMock.mockImplementationOnce(() => {
    started();
    return pending;
  });
  return { sent, release };
}

it("rejects late private reads on sign-out", async () => {
  await hydrate();
  const request = pendingResponse();
  const pending = apiClient("/api/a", successSchema);
  await request.sent;
  await auth().logout();
  request.release(response({ success: true }));
  await expect(pending).rejects.toThrow("Account changed");
});

it("discards old account failures instead of expiring the next account", async () => {
  await hydrate();
  const request = pendingResponse();
  const pending = apiClient("/api/a", successSchema);
  await request.sent;
  queryClient.setQueryData(key, ["private"]);
  fetchMock.mockResolvedValueOnce(response(next));
  await auth().login("google");
  request.release(expired());
  await expect(pending).rejects.toMatchObject({ status: 401 });
  expect(auth().user).toEqual(next);
  expect(queryClient.getQueryData(key)).toBeUndefined();
});

it("won't reopen a previous account when a registration result arrives after account change", async () => {
  fetchMock.mockResolvedValueOnce(
    response(
      {
        error: "Membership required",
        code: "MEMBERSHIP_REQUIRED",
        identityId: user.id,
      },
      403,
    ),
  );
  await auth().hydrate();
  const request = pendingResponse();
  const pending = auth().register({
    businessName: "Business",
    username: "owner",
  });
  await request.sent;
  fetchMock.mockResolvedValueOnce(response(next));
  await auth().login("apple");
  request.release(response(user));
  await expect(pending).rejects.toThrow("Account changed");
  expect(auth().user).toEqual(next);
});

it("a late provider result cannot restore a session after logout", async () => {
  let release!: (result: "complete") => void;
  jest.mocked(signInProvider).mockReturnValueOnce(
    new Promise<"complete">((resolve) => {
      release = resolve;
    }),
  );
  const login = auth().login("google");
  await auth().logout();
  release("complete");
  await login;
  expect(auth().status).toBe("signedOut");
  expect(fetchMock).not.toHaveBeenCalled();
});

it("ignores stale hydration when the provider has changed", async () => {
  const request = pendingResponse();
  const pending = auth().hydrate();
  await request.sent;
  fetchMock.mockResolvedValueOnce(response(next));
  await auth().login("apple");
  request.release(expired());
  await pending;
  expect(auth().user).toEqual(next);
  expect(clearProviderCookie).not.toHaveBeenCalled();
});

it("binds mutations to the displayed user and refuses a changed web cookie", async () => {
  await hydrate();
  jest.mocked(getProviderCookie).mockResolvedValueOnce(undefined);
  fetchMock.mockResolvedValueOnce(expired());
  await expect(
    apiClient("/api/products", successSchema, { method: "POST", body: {} }),
  ).rejects.toMatchObject({ status: 401 });
  expect(fetchMock).toHaveBeenCalledWith(
    "https://api.test/api/products",
    expect.objectContaining({
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-Expected-User": user.id,
      },
    }),
  );
  expect(auth().status).toBe("signedOut");
});

it("rechecks the expected web identity on focus, preserving a valid session on network loss", async () => {
  await hydrate();
  const os = Platform.OS;
  const add = window.addEventListener;
  const remove = window.removeEventListener;
  const listener = jest.fn();
  Platform.OS = "web";
  window.addEventListener = listener;
  window.removeEventListener = jest.fn();
  const cleanup = observeWebSession();
  try {
    expect(listener).toHaveBeenCalledWith("focus", expect.any(Function));
    const onFocus = listener.mock.calls[0][1];
    fetchMock
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce(expired());
    onFocus();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(auth().status).toBe("signedIn");
    onFocus();
    await waitFor(() => expect(auth().status).toBe("signedOut"));
    expect(fetchMock.mock.calls[1][1].headers["X-Expected-User"]).toBe(user.id);
  } finally {
    cleanup?.();
    window.addEventListener = add;
    window.removeEventListener = remove;
    Platform.OS = os;
  }
});
