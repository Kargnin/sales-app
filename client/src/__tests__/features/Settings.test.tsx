import "react-native-reanimated";
import { act, screen, userEvent } from "@testing-library/react-native";
import { onlineManager } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import type { AccountSecurity } from "@sales-app/shared";
import { shopAdmin, store } from "../../test/shop-fixtures";
import { visitTeam } from "../../test/visit-detail";
import { queryClient } from "../../lib/queryClient";
import { signOutProvider } from "../../lib/provider";
import { useAuthStore } from "../../stores/authStore";
import { useOrderDraft } from "../../stores/orderDraft";

jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../global.css", () => ({}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));

const security: AccountSecurity = {
  user: shopAdmin,
  provider: "apple",
  signedInAt: "2026-12-17T02:00:00.000Z",
  expiresAt: "2026-12-24T02:00:00.000Z",
  otherSessionCount: 2,
};
const fieldSecurity: AccountSecurity = {
  ...security,
  user: {
    ...shopAdmin,
    id: visitTeam.salesmen[0].id,
    role: "salesman",
    username: "Ravi",
    email: "ravi@example.test",
  },
  provider: "google",
};
let currentAccount: AccountSecurity;
const emptyPage = { ...visitTeam.pagination, totalCount: 0, totalPages: 0 };
const originalFetch = globalThis.fetch;
const readAccount = jest.fn();
const readSettings = jest.fn();
const write = jest.fn();
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
const open = (account = security) => {
  currentAccount = account;
  const initialUrl = account.user.role === "salesman" ? "/field/me" : "/more";
  return renderRouter("./app", { initialUrl });
};
const user = userEvent.setup();
const press = async (name: string) =>
  user.press(await screen.findByRole("button", { name, disabled: false }));
const phoneLabel = "Phone number (optional)";
const timeoutLabel = "Timeout in minutes";

beforeEach(() => {
  currentAccount = security;
  readAccount.mockImplementation(() => response(currentAccount));
  readSettings.mockImplementation(() =>
    response({ visitSessionTimeoutMinutes: 30 }),
  );
  globalThis.fetch = async (url, init) => {
    const { pathname } = new URL(String(url));
    if (init?.method !== "GET")
      return write(
        pathname,
        init?.method,
        JSON.parse(String(init?.body)),
        new Headers(init?.headers).get("X-Expected-User"),
      );
    switch (pathname) {
      case "/api/users":
        return response(visitTeam);
      case "/api/users/me":
        return response(currentAccount.user);
      case "/api/visits/sessions":
        return response({
          sessions: [],
          visitor: null,
          serverTime: security.signedInAt,
          pagination: emptyPage,
        });
      case "/api/notifications":
        return response({
          notifications: [],
          unreadCount: 0,
          readThrough: "a".repeat(64),
          pagination: emptyPage,
        });
      case "/api/notifications/unread-count":
        return response({ unreadCount: 0 });
      case "/api/users/me/security":
        return readAccount();
      case "/api/tenant/settings":
        return readSettings();
      default:
        throw new Error("Unexpected endpoint " + pathname);
    }
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  queryClient.clear();
  readAccount.mockReset();
  readSettings.mockReset();
  write.mockReset();
  jest.clearAllMocks();
  onlineManager.setOnline(true);
});

it("rejects a Salesman deep link before loading private settings", async () => {
  globalThis.fetch = jest.fn(async () =>
    response({ ...shopAdmin, role: "salesman" }),
  );
  await open();
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
  expect(globalThis.fetch).toHaveBeenCalledTimes(1);
});

it.each(["Open profile for Owner", "Navigate to Profile & settings"])(
  "opens the protected route from the drawer via %s",
  async (name) => {
    await renderRouter("./app", { initialUrl: "/team" });
    await press("Open side menu");
    expect(readAccount).not.toHaveBeenCalled();
    await user.press(screen.getByRole("link", { name }));
    expect(await screen.findByLabelText(phoneLabel)).toBeVisible();
    expect(await screen.findByLabelText(timeoutLabel)).toBeVisible();
  },
);

it.each([
  { account: security, refresh: "Refresh settings" },
  { account: fieldSecurity, refresh: "Refresh account" },
])(
  "clears the private screen and cache on session expiry via $refresh",
  async ({ account, refresh }) => {
    await open(account);
    expect(await screen.findByLabelText(phoneLabel)).toBeVisible();
    readAccount.mockResolvedValueOnce(response({ error: "Expired" }, 401));
    await press(refresh);
    expect(
      await screen.findByRole("button", { name: "Continue with Apple" }),
    ).toBeVisible();
    expect(screen.queryByLabelText(phoneLabel)).not.toBeOnTheScreen();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  },
);

it("hides cached settings and closure after a denied refresh", async () => {
  await open();
  expect(await screen.findByLabelText(timeoutLabel)).toBeVisible();
  readSettings.mockResolvedValueOnce(response({ error: "Denied" }, 403));
  await press("Refresh settings");
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
  expect(screen.queryByLabelText(timeoutLabel)).not.toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Close business" }),
  ).not.toBeOnTheScreen();
  for (const resource of ["account-security", "tenant-settings"]) {
    expect(
      queryClient.getQueryData([shopAdmin.tenantId, shopAdmin.id, resource]),
    ).toBeUndefined();
  }
  await act(() => onlineManager.setOnline(false));
  expect(screen.queryByLabelText(timeoutLabel)).not.toBeOnTheScreen();
  expect(screen.queryByLabelText(phoneLabel)).not.toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Close business" }),
  ).not.toBeOnTheScreen();
  await act(() => onlineManager.setOnline(true));
  expect(screen.getByRole("heading", { name: "Access denied" })).toBeVisible();
  expect(readSettings).toHaveBeenCalledTimes(2);
});

it.each([security, fieldSecurity])(
  "shows only the linked $provider provider for $user.role and preserves the phone edit and Order draft through retry",
  async (account) => {
    const member = account.user;
    const phone = "9876543210";
    write
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(response({ ...member, phone }))
      .mockResolvedValueOnce(response(member));
    await open(account);
    const input = await screen.findByLabelText(phoneLabel);
    expect(screen.getByText(member.email)).toBeVisible();
    const apple = account.provider === "apple";
    expect(
      screen.getByText(apple ? /recover.*Apple/i : /recover.*Google/i),
    ).toBeVisible();
    expect(
      screen.queryByText(apple ? /password|Google/i : /password|Apple/i),
    ).not.toBeOnTheScreen();
    const items = [{ productId: store.id, quantity: 2 }];
    useOrderDraft.setState({ items });
    await user.type(input, "987");
    await press("Save phone number");
    expect(await screen.findByText(/at least 10 digits/)).toBeVisible();
    expect(write).not.toHaveBeenCalled();
    await user.type(input, "6543210");
    await press("Save phone number");
    expect(await screen.findByText(/Couldn’t confirm/)).toBeVisible();
    expect(input).toHaveDisplayValue(phone);
    expect(useAuthStore.getState().user?.phone).toBeNull();
    await press("Save phone number");
    expect(await screen.findByText("Phone number updated.")).toBeVisible();
    expect(write).toHaveBeenCalledWith(
      "/api/users/me",
      "PATCH",
      { phone, submissionId: expect.any(String) },
      member.id,
    );
    expect(write.mock.calls[0]).toEqual(write.mock.calls[1]);
    expect(useAuthStore.getState().user?.phone).toBe(phone);
    expect(useOrderDraft.getState().items).toEqual(items);
    await user.clear(input);
    await press("Save phone number");
    expect(await screen.findByText("Phone number updated.")).toBeVisible();
    expect(write.mock.calls[2][2].phone).toBeNull();
    expect(useAuthStore.getState().user?.phone).toBeNull();
  },
);

it("keeps edits offline and after a conflict, and accepts only whole minutes from 5 to 30", async () => {
  write
    .mockResolvedValueOnce(
      response({ error: "Settings changed. Review and try again." }, 409),
    )
    .mockResolvedValueOnce(response({ visitSessionTimeoutMinutes: 5 }));
  await open();
  const input = await screen.findByLabelText(timeoutLabel);
  expect(input).toHaveDisplayValue("30");
  for (const invalid of ["31", "4", "5.5"]) {
    await user.clear(input);
    await user.type(input, invalid);
    await press("Save timeout");
    expect(await screen.findByText(/Enter a whole number/)).toBeVisible();
  }
  expect(write).not.toHaveBeenCalled();
  await user.clear(input);
  await user.type(input, "5");
  await act(() => onlineManager.setOnline(false));
  expect(screen.getByRole("button", { name: "Save timeout" })).toBeDisabled();
  await act(() => onlineManager.setOnline(true));
  await press("Save timeout");
  expect(await screen.findByText(/Settings changed/)).toBeVisible();
  expect(input).toHaveDisplayValue("5");
  await press("Save timeout");
  expect(await screen.findByText("Visit timeout updated.")).toBeVisible();
  expect(write).toHaveBeenCalledWith(
    "/api/tenant/settings",
    "PATCH",
    { visitSessionTimeoutMinutes: 5, submissionId: expect.any(String) },
    shopAdmin.id,
  );
  expect(screen.getByRole("button", { name: "Save timeout" })).toBeDisabled();
});

it("doesn't claim a stale receipt overwrote a more recent change", async () => {
  write.mockResolvedValueOnce(response({ visitSessionTimeoutMinutes: 15 }));
  await open();
  const input = await screen.findByLabelText(timeoutLabel);
  await user.clear(input);
  await user.type(input, "20");
  await press("Save timeout");
  expect(await screen.findByText(/newer change/)).toBeVisible();
  expect(screen.queryByText("Visit timeout updated.")).not.toBeOnTheScreen();
  await press("Cancel changes to " + timeoutLabel);
  expect(input).toHaveDisplayValue("15");
});

it.each([security, fieldSecurity])(
  "confirms remote revocation and clears this $user.role session only at sign-out",
  async (account) => {
    await open(account);
    const items = [{ productId: store.id, quantity: 2 }];
    useOrderDraft.setState({ items });
    await press("Sign out other sessions");
    await press("Cancel");
    expect(write).not.toHaveBeenCalled();
    await press("Sign out other sessions");
    write.mockResolvedValueOnce(response({ success: true }));
    readAccount.mockResolvedValueOnce(
      response({ ...account, otherSessionCount: 0 }),
    );
    await press("Confirm and sign out others");
    expect(await screen.findByText("No other active sessions.")).toBeVisible();
    expect(write).toHaveBeenCalledWith(
      "/api/users/me/revoke-other-sessions",
      "POST",
      { submissionId: expect.any(String) },
      account.user.id,
    );
    expect(signOutProvider).not.toHaveBeenCalled();
    expect(useOrderDraft.getState().items).toEqual(items);
    await press("Sign out on this device");
    await press("Confirm sign-out");
    expect(
      await screen.findByRole("button", { name: "Continue with Google" }),
    ).toBeVisible();
    expect(signOutProvider).toHaveBeenCalledWith(account.user.id);
    expect(useOrderDraft.getState().scope).toBeNull();
    expect(screen.queryByText(account.user.email)).not.toBeOnTheScreen();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  },
);

it("recovers from a settings load error without exposing a guessed timeout", async () => {
  readSettings.mockRejectedValueOnce(new Error("offline"));
  await open();
  expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
  expect(screen.queryByLabelText(timeoutLabel)).not.toBeOnTheScreen();
  expect(screen.getByLabelText(phoneLabel)).toBeVisible();
  await press("Retry");
  expect(await screen.findByLabelText(timeoutLabel)).toHaveDisplayValue("30");
});

it("opens Me without Admin controls or Tenant requests and rejects another role's profile", async () => {
  readAccount.mockResolvedValueOnce(
    response({ ...security, user: { ...fieldSecurity.user, role: "admin" } }),
  );
  await open(fieldSecurity);
  expect(await screen.findByText("Invalid server response.")).toBeVisible();
  expect(screen.queryByText(fieldSecurity.user.email)).not.toBeOnTheScreen();
  expect(
    screen.getByRole("button", { name: "Sign out on this device" }),
  ).toBeEnabled();
  await press("Retry");
  expect(await screen.findByText("Salesman · Active")).toBeVisible();
  expect(screen.getByText(fieldSecurity.user.email)).toBeVisible();
  expect(screen.getByText(/Signed in /)).toBeVisible();
  expect(screen.getByText(/Expires /)).toBeVisible();
  expect(screen.queryByLabelText(timeoutLabel)).not.toBeOnTheScreen();
  expect(
    screen.queryByText(/Close business|Administrator|Help|Support/),
  ).not.toBeOnTheScreen();
  expect(readSettings).not.toHaveBeenCalled();
});

it("refreshes sessions when returning to Me without overwriting an unsaved phone edit", async () => {
  await open(fieldSecurity);
  const input = await screen.findByLabelText(phoneLabel);
  await user.type(input, "9999999991");
  await press("Notifications, 0 unread");
  expect(await screen.findByText("No notifications yet")).toBeVisible();
  readAccount.mockResolvedValueOnce(
    response({
      ...fieldSecurity,
      user: { ...fieldSecurity.user, phone: "9999999992" },
      otherSessionCount: 1,
    }),
  );
  await press("Back");
  expect(await screen.findByText("1 other active session")).toBeVisible();
  expect(screen.getByLabelText(phoneLabel)).toHaveDisplayValue("9999999991");
  await press("Cancel changes to " + phoneLabel);
  expect(screen.getByLabelText(phoneLabel)).toHaveDisplayValue("9999999992");
  expect(readSettings).not.toHaveBeenCalled();
});

it("retries an unconfirmed Salesman session revocation only on request", async () => {
  await open(fieldSecurity);
  await press("Sign out other sessions");
  write.mockRejectedValueOnce(new Error("offline"));
  await press("Confirm and sign out others");
  expect(await screen.findByText(/Couldn’t confirm/)).toBeVisible();
  await act(() => onlineManager.setOnline(false));
  expect(
    screen.getByRole("button", { name: "Confirm and sign out others" }),
  ).toBeDisabled();
  await act(() => onlineManager.setOnline(true));
  expect(
    await screen.findByRole("button", {
      name: "Confirm and sign out others",
      disabled: false,
    }),
  ).toBeVisible();
  expect(write).toHaveBeenCalledTimes(1);
  write.mockResolvedValueOnce(response({ success: true }));
  readAccount.mockResolvedValueOnce(
    response({ ...fieldSecurity, otherSessionCount: 0 }),
  );
  await press("Confirm and sign out others");
  expect(await screen.findByText("No other active sessions.")).toBeVisible();
  expect(write.mock.calls[0]).toEqual(write.mock.calls[1]);
  expect(signOutProvider).not.toHaveBeenCalled();
});

it("keeps field edits through a failed refresh, blocks stale actions and discards denied sessions", async () => {
  await open(fieldSecurity);
  const input = await screen.findByLabelText(phoneLabel);
  const phone = "9999999991";
  await user.type(input, phone);
  readAccount.mockRejectedValueOnce(new Error("offline"));
  await press("Refresh account");
  expect(await screen.findByText(/Showing saved details/)).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Save phone number" }),
  ).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "Sign out other sessions" }),
  ).toBeDisabled();
  await act(() => onlineManager.setOnline(false));
  expect(screen.getByText(/Reconnect to refresh your account/)).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Refresh account" }),
  ).toBeDisabled();
  await act(() => onlineManager.setOnline(true));
  expect(
    await screen.findByRole("button", {
      name: "Save phone number",
      disabled: false,
    }),
  ).toBeVisible();
  expect(input).toHaveDisplayValue(phone);
  expect(write).not.toHaveBeenCalled();
  readAccount.mockResolvedValueOnce(response({ error: "Denied" }, 403));
  await press("Refresh account");
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
  expect(screen.queryByLabelText(phoneLabel)).not.toBeOnTheScreen();
  const { tenantId, id } = fieldSecurity.user;
  expect(
    queryClient.getQueryData([tenantId, id, "account-security"]),
  ).toBeUndefined();
  expect(readSettings).not.toHaveBeenCalled();
});
