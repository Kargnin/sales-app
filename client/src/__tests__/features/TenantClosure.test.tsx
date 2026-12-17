import "react-native-reanimated";
import { act, screen, userEvent } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import {
  cancelClosureSchema,
  requestClosureSchema,
  successSchema,
} from "@sales-app/shared";
import { apiClient } from "../../lib/apiClient";
import {
  closeFirebaseReads,
  readProductSnapshot,
} from "../../lib/firebaseReads";
import { formatTimestamp } from "../../lib/format";
import {
  clearProviderCookie,
  signInProvider,
  signOutProvider,
} from "../../lib/provider";
import { queryClient } from "../../lib/queryClient";
import { useAuthStore } from "../../stores/authStore";
import { useOrderDraft } from "../../stores/orderDraft";
import { shopAdmin, store } from "../../test/shop-fixtures";

jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../global.css", () => ({}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));

const path = "/api/tenant/closure";
const me = "/api/users/me";
const closure = {
  closureId: "6f5fdeef-0f1b-43b7-a69c-85b290ed8296",
  closureRequestedAt: "2026-12-17T03:00:00.000Z",
  eraseAfter: "2027-01-16T03:00:00.000Z",
};

const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const closing = () =>
  response(
    {
      error: "Only closure cancellation is available",
      code: "TENANT_CLOSING",
      identityId: shopAdmin.id,
      ...closure,
    },
    403,
  );
const expired = () => response({ error: "Session is no longer active" }, 401);
const originalFetch = globalThis.fetch;
const request = jest.fn();
const press = async (name: string) =>
  userEvent
    .setup()
    .press(await screen.findByRole("button", { name, disabled: false }));

beforeEach(() => {
  globalThis.fetch = async (url, init) =>
    request(
      new URL(String(url)).pathname,
      init?.method,
      init?.body && JSON.parse(String(init.body)),
      new Headers(init?.headers).get("X-Expected-User"),
    );
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  queryClient.clear();
  request.mockReset();
  jest.clearAllMocks();
});

async function settings() {
  request.mockImplementation((url: string) => {
    if (url === me) return response(shopAdmin);
    if (url === "/api/users/me/security")
      return response({
        user: shopAdmin,
        provider: "google",
        otherSessionCount: 1,
        signedInAt: "2026-12-17T02:30:00.000Z",
        expiresAt: "2026-12-24T02:30:00.000Z",
      });
    if (url === "/api/notifications/unread-count")
      return response({ unreadCount: 0 });
    if (url === "/api/tenant/settings")
      return response({ visitSessionTimeoutMinutes: 30 });
    throw new Error("Unexpected endpoint");
  });
  await renderRouter("./app", { initialUrl: "/more" });
  await screen.findByLabelText("Timeout in minutes");
  useOrderDraft.setState({ items: [{ productId: store.id, quantity: 2 }] });
  request.mockClear();
  jest.mocked(closeFirebaseReads).mockClear();
}

it("requires confirmation, rechecks a lost receipt and clears both access paths only after acknowledgement", async () => {
  await settings();
  await press("Close business");
  expect(screen.getByRole("heading", { name: "Close Soap Co?" })).toBeVisible();
  expect(screen.getByText(/30-day grace/)).toBeVisible();
  expect(screen.getByText(/irreversible.*sealed/)).toBeVisible();
  await press("Keep business open");
  expect(request).not.toHaveBeenCalled();
  await press("Close business");

  request.mockRejectedValueOnce(new Error("connection lost"));
  await press("Confirm closure and sign out");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Couldn’t confirm closure/,
  );
  const body = requestClosureSchema.parse(request.mock.calls[0][2]);
  expect(request.mock.calls).toEqual([
    [path, "POST", body, shopAdmin.id],
    [me, "GET", undefined, shopAdmin.id],
  ]);
  expect(useOrderDraft.getState().items).toHaveLength(1);
  expect(clearProviderCookie).not.toHaveBeenCalled();

  request.mockResolvedValueOnce(
    response({ ...closure, closureId: body.submissionId }),
  );
  await press("Confirm closure and sign out");
  expect(await screen.findByText(/Closure requested/)).toHaveTextContent(
    new RegExp(formatTimestamp(closure.eraseAfter)),
  );
  expect(request.mock.calls[2]).toEqual(request.mock.calls[0]);
  expect(useAuthStore.getState()).toMatchObject({
    status: "signedOut",
    user: null,
    closure: null,
  });
  expect(useOrderDraft.getState()).toMatchObject({ items: [], scope: null });
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  expect(closeFirebaseReads).toHaveBeenCalledTimes(1);
  expect(clearProviderCookie).toHaveBeenCalledTimes(1);
  expect(signOutProvider).not.toHaveBeenCalled();
  expect(
    screen.queryByRole("button", { name: "Cancel closure" }),
  ).not.toBeOnTheScreen();

  request.mockResolvedValueOnce(closing());
  await press("Continue with Google");
  expect(signInProvider).toHaveBeenCalledWith("google");
  expect(
    await screen.findByRole("heading", { name: "Business closure pending" }),
  ).toBeVisible();
  expect(screen.getByText(/Cancel before/)).toHaveTextContent(
    new RegExp(formatTimestamp(closure.eraseAfter)),
  );
});

it("hides private data after a lost closure reply and never replays the command on reconnect", async () => {
  await settings();
  request
    .mockRejectedValueOnce(new Error("lost response"))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(expired());
  await press("Close business");
  await press("Confirm closure and sign out");
  expect(await screen.findByText("Can’t verify your session")).toBeVisible();
  expect(screen.queryByText("Close business")).not.toBeOnTheScreen();
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  expect(closeFirebaseReads).toHaveBeenCalledTimes(1);
  expect(clearProviderCookie).not.toHaveBeenCalled();
  await press("Try again");
  expect(
    await screen.findByRole("button", { name: "Continue with Google" }),
  ).toBeVisible();
  expect(request.mock.calls.map(([url, method]) => [url, method])).toEqual([
    [path, "POST"],
    [me, "GET"],
    [me, "GET"],
  ]);
  expect(clearProviderCookie).toHaveBeenCalledTimes(1);
  expect(useOrderDraft.getState().scope).toBeNull();
});

it("binds offline sign-out to the original Admin after losing both closure and session replies", async () => {
  await settings();
  request
    .mockRejectedValueOnce(new Error("lost response"))
    .mockRejectedValueOnce(new Error("offline"));
  await press("Close business");
  await press("Confirm closure and sign out");
  expect(await screen.findByText("Can’t verify your session")).toBeVisible();
  expect(screen.queryByLabelText("Timeout in minutes")).not.toBeOnTheScreen();
  await expect(apiClient("/api/orders", successSchema)).rejects.toMatchObject({
    status: 401,
  });
  await press("Sign out");
  expect(signOutProvider).toHaveBeenCalledWith(shopAdmin.id);
  expect(request).toHaveBeenCalledTimes(2);
});

it("keeps a deep link restricted, checks the deadline and retries cancellation with one receipt before restoring membership", async () => {
  request.mockResolvedValueOnce(closing());
  await renderRouter("./app", { initialUrl: "/more" });
  await screen.findByRole("heading", { name: "Business closure pending" });
  expect(screen.queryByLabelText("Timeout in minutes")).not.toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Open side menu" }),
  ).not.toBeOnTheScreen();
  await expect(apiClient("/api/orders", successSchema)).rejects.toMatchObject({
    status: 401,
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(readProductSnapshot).not.toHaveBeenCalled();

  request.mockResolvedValueOnce(response(closure));
  await press("Cancel closure");
  await press("Keep closure scheduled");
  expect(request.mock.calls[1]).toEqual([path, "GET", undefined, shopAdmin.id]);

  request
    .mockResolvedValueOnce(response(closure))
    .mockRejectedValueOnce(new Error("lost response"));
  await press("Cancel closure");
  await press("Reopen business");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Couldn’t confirm cancellation/,
  );
  expect(useAuthStore.getState().status).toBe("tenantClosing");
  expect(clearProviderCookie).not.toHaveBeenCalled();
  const body = cancelClosureSchema.parse(request.mock.calls[3][2]);
  expect(body.closureId).toEqual(closure.closureId);
  expect(body.submissionId).not.toEqual(closure.closureId);

  let release!: (response: Response) => void;
  request
    .mockResolvedValueOnce(response({ success: true }))
    .mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
  await press("Reopen business");
  expect(request.mock.calls.slice(3)).toEqual([
    [path + "/cancel", "POST", body, shopAdmin.id],
    [path + "/cancel", "POST", body, shopAdmin.id],
    [me, "GET", undefined, shopAdmin.id],
  ]);
  expect(useAuthStore.getState().user).toBeNull();
  await act(() => release(response(shopAdmin)));
  expect(
    await screen.findByRole("button", { name: "Close business" }),
  ).toBeVisible();
  expect(useAuthStore.getState()).toMatchObject({
    status: "signedIn",
    user: shopAdmin,
    closure: null,
  });
});

it("rejects cancellation at the server deadline, even if it was valid when the dialog opened", async () => {
  request
    .mockResolvedValueOnce(closing())
    .mockResolvedValueOnce(response(closure))
    .mockResolvedValueOnce(response({ error: "No cancellable closure" }, 409))
    .mockResolvedValueOnce(expired());
  await renderRouter("./app", { initialUrl: "/orders" });
  await press("Cancel closure");
  await press("Reopen business");
  expect(
    await screen.findByRole("button", { name: "Continue with Apple" }),
  ).toBeVisible();
  expect(screen.queryByText("Reopen business")).not.toBeOnTheScreen();
  expect(clearProviderCookie).toHaveBeenCalledTimes(1);
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    me,
    path,
    path + "/cancel",
    me,
  ]);
});

it("rejects a changed browser session during recovery and never posts a cancellation", async () => {
  request
    .mockResolvedValueOnce(closing())
    .mockRejectedValueOnce(new Error("temporary outage"))
    .mockResolvedValueOnce(expired());
  await renderRouter("./app", { initialUrl: "/team" });
  await press("Cancel closure");
  expect(await screen.findByRole("alert")).toHaveTextContent(/Couldn’t check/);
  expect(clearProviderCookie).not.toHaveBeenCalled();
  await press("Cancel closure");
  expect(await screen.findByText(/Recovery access ended/)).toBeVisible();
  expect(request.mock.calls.slice(1)).toEqual([
    [path, "GET", undefined, shopAdmin.id],
    [path, "GET", undefined, shopAdmin.id],
  ]);
  expect(clearProviderCookie).toHaveBeenCalledTimes(1);
});

it("removes private data on an in-session closing response and binds sign-out to the recovery identity", async () => {
  await settings();
  request.mockResolvedValueOnce(closing());
  await act(async () => {
    await expect(apiClient("/api/orders", successSchema)).rejects.toMatchObject(
      { status: 403 },
    );
  });
  expect(await screen.findByText("Business closure pending")).toBeVisible();
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  expect(useOrderDraft.getState().scope).toBeNull();
  expect(closeFirebaseReads).toHaveBeenCalledTimes(1);
  expect(clearProviderCookie).not.toHaveBeenCalled();
  await press("Sign out");
  expect(screen.getByText(/Closure stays scheduled/)).toBeVisible();
  await press("Confirm sign-out");
  expect(signOutProvider).toHaveBeenCalledWith(shopAdmin.id);
  expect(request).toHaveBeenCalledTimes(1);
});
