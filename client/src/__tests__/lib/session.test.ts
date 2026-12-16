import { successSchema, teamSchema, type User } from "@sales-app/shared";
import { apiClient, setApiErrors, ApiError } from "../../lib/apiClient";
import { queryClient } from "../../lib/queryClient";
import { storage } from "../../lib/storage";
import { useAuthStore } from "../../stores/authStore";

jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("../../lib/storage", () => ({
  storage: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    deleteItem: jest.fn(),
  },
}));

const saved = jest.mocked(storage);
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
const tokens = { accessToken: "old", refreshToken: "refresh" };
const key = [user.tenantId, user.id, "orders"];
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
const expired = () => response({ error: "Expired token" }, 401);
const fetchMock = jest.fn();
const originalFetch = globalThis.fetch;

beforeEach(() => {
  globalThis.fetch = fetchMock;
  saved.getItem.mockResolvedValue(JSON.stringify(tokens));
});
afterEach(async () => {
  fetchMock.mockResolvedValue(response({ message: "Logged out" }));
  await auth().logout();
  fetchMock.mockReset();
  jest.clearAllMocks();
  globalThis.fetch = originalFetch;
});

it("preserves credentials when hydration fails and checks the original session again on retry", async () => {
  fetchMock.mockRejectedValueOnce(new TypeError("Network error"));
  await auth().hydrate();

  expect(auth()).toMatchObject({ status: "offline", user: null });
  expect(saved.deleteItem).not.toHaveBeenCalled();
  fetchMock.mockResolvedValueOnce(response(user));
  await auth().hydrate();
  expect(auth()).toMatchObject({ status: "signedIn", user });
});

it("does not delete credentials when refresh is unavailable", async () => {
  fetchMock
    .mockResolvedValueOnce(expired())
    .mockResolvedValueOnce(response({ error: "Unavailable" }, 503));
  await auth().hydrate();
  expect(auth()).toMatchObject({ status: "offline", user: null });
  expect(saved.deleteItem).not.toHaveBeenCalled();
});

it("deduplicates refresh and retries requests only with the acknowledged token", async () => {
  fetchMock.mockResolvedValueOnce(response(user));
  await auth().hydrate();

  fetchMock
    .mockResolvedValueOnce(expired())
    .mockResolvedValueOnce(expired())
    .mockResolvedValueOnce(
      response({ accessToken: "renewed", refreshToken: "next" }),
    )
    .mockImplementation(() => Promise.resolve(response({ success: true })));
  await Promise.all([
    apiClient("/api/a", successSchema),
    apiClient("/api/b", successSchema),
  ]);
  expect(
    fetchMock.mock.calls.filter(([url]) => url.endsWith("/auth/refresh")),
  ).toHaveLength(1);
  expect(saved.setItem).toHaveBeenCalledTimes(1);
  expect(
    fetchMock.mock.calls
      .slice(-2)
      .map(([, config]) => config.headers.Authorization),
  ).toEqual(["Bearer renewed", "Bearer renewed"]);
});

it("clears credentials, identity and all private cache exactly once for concurrent invalid sessions", async () => {
  fetchMock.mockResolvedValueOnce(response(user));
  await auth().hydrate();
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
  expect(saved.deleteItem).toHaveBeenCalledTimes(1);
  expect(auth()).toMatchObject({ status: "signedOut", user: null });
  expect(queryClient.getQueryData(key)).toBeUndefined();
});

it("does not carry cached data to another account, even when an old request returns late", async () => {
  fetchMock.mockResolvedValueOnce(response(user));
  await auth().hydrate();
  queryClient.setQueryData(key, ["private"]);
  let release!: (response: Response) => void;
  fetchMock.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const pending = apiClient("/api/a", successSchema);
  const next = {
    ...user,
    id: "00040eba-4b15-46f9-a616-349361fe37c1",
    tenantId: "63fef43a-6ad7-477b-aa71-b61e5c74f1d2",
  };
  fetchMock.mockResolvedValueOnce(
    response({
      user: next,
      accessToken: "second",
      refreshToken: "second-refresh",
    }),
  );
  await auth().login({ username: "other", password: "password" });
  release(expired());
  await expect(pending).rejects.toMatchObject({ status: 401 });
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(queryClient.getQueryData(key)).toBeUndefined();
  expect(auth()).toMatchObject({ status: "signedIn", user: next });
});

it("does not treat a forbidden response or malformed payload as a logout", async () => {
  fetchMock.mockResolvedValueOnce(response(user));
  await auth().hydrate();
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
  expect(saved.deleteItem).not.toHaveBeenCalled();
});

it("preserves dotted server validation errors and a form-level message", async () => {
  const fields = {
    "items.0.quantity": ["Only whole numbers"],
    _form: ["Check the quantity"],
  };
  fetchMock
    .mockResolvedValueOnce(response(user))
    .mockResolvedValueOnce(
      response({ error: "Validation failed", fields }, 400),
    );
  await auth().hydrate();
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

it("clears the local session immediately, even when logout cannot reach the server", async () => {
  fetchMock.mockResolvedValueOnce(response(user));
  await auth().hydrate();
  queryClient.setQueryData(key, ["private"]);
  fetchMock.mockRejectedValueOnce(new TypeError("Network error"));
  await auth().logout();
  expect(auth()).toMatchObject({ status: "signedOut", user: null });
  expect(saved.deleteItem).toHaveBeenCalledTimes(1);
  expect(queryClient.getQueryData(key)).toBeUndefined();
  expect(queryClient.getDefaultOptions().mutations).toMatchObject({
    networkMode: "always",
    retry: false,
  });
});

it("discards successful private responses that arrive after logout", async () => {
  fetchMock.mockResolvedValueOnce(response(user));
  await auth().hydrate();
  let release!: (response: Response) => void;
  fetchMock
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    )
    .mockResolvedValueOnce(response({ message: "Logout" }));
  const pending = apiClient("/api/a", successSchema);
  await auth().logout();
  release(response({ success: true }));
  await expect(pending).rejects.toThrow("Account changed");
  expect(auth().status).toBe("signedOut");
});

function deferResponse() {
  let release!: (value: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  fetchMock.mockReturnValueOnce(pending);
  return release;
}

it("only stores the latest sign-in when a previous registration resolves late", async () => {
  const complete = deferResponse();
  const first = auth().register({
    businessName: "Old business",
    username: "old",
    password: "password",
    email: "old@example.com",
  });
  const secondUser = { ...user, id: "00040eba-4b15-46f9-a616-349361fe37c1" };
  const secondTokens = { accessToken: "latest", refreshToken: "newest" };
  fetchMock.mockResolvedValueOnce(
    response({ ...secondTokens, user: secondUser }),
  );
  await auth().login({ username: "next", password: "password" });
  complete(response({ ...tokens, user }));
  await first;
  expect(auth().user).toEqual(secondUser);
  expect(saved.setItem).toHaveBeenCalledTimes(1);
  expect(JSON.parse(saved.setItem.mock.calls[0][1])).toEqual(secondTokens);
});

it("does not restore a signed-out session from a late login response", async () => {
  const complete = deferResponse();
  const login = auth().login({ username: "owner", password: "password" });
  await auth().logout();
  complete(response({ ...tokens, user }));
  await login;
  expect(auth()).toMatchObject({ status: "signedOut", user: null });
  expect(saved.setItem).not.toHaveBeenCalled();
});

it("does not reopen the app from a stale credential read after logout", async () => {
  let release!: (value: string) => void;
  saved.getItem.mockReturnValueOnce(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  const pending = auth().hydrate();
  await auth().logout();
  release(JSON.stringify(tokens));
  await pending;
  expect(fetchMock).not.toHaveBeenCalled();
  expect(auth()).toMatchObject({ status: "signedOut", user: null });
});
