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
const originalFetch = globalThis.fetch;
const readAccount = jest.fn();
const readSettings = jest.fn();
const write = jest.fn();
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
const open = () => renderRouter("./app", { initialUrl: "/more" });
const user = userEvent.setup();
const press = async (name: string) =>
  user.press(await screen.findByRole("button", { name, disabled: false }));
const phoneLabel = "Phone number (optional)";
const timeoutLabel = "Timeout in minutes";

beforeEach(() => {
  readAccount.mockImplementation(() => response(security));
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
        return response(shopAdmin);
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

it("clears the private screen and cached details when the session is revoked", async () => {
  await open();
  expect(await screen.findByLabelText(phoneLabel)).toBeVisible();
  readAccount.mockResolvedValueOnce(response({ error: "Expired" }, 401));
  await press("Refresh settings");
  expect(
    await screen.findByRole("button", { name: "Continue with Apple" }),
  ).toBeVisible();
  expect(screen.queryByLabelText(phoneLabel)).not.toBeOnTheScreen();
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
});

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

it("shows only the linked provider, validates the phone, and preserves the Order draft through retry", async () => {
  const phone = "9876543210";
  write
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(response({ ...shopAdmin, phone }))
    .mockResolvedValueOnce(response(shopAdmin));
  await open();
  const input = await screen.findByLabelText(phoneLabel);
  expect(screen.getByText(shopAdmin.email)).toBeVisible();
  expect(screen.getByText(/recover.*Apple/i)).toBeVisible();
  expect(screen.queryByText(/password|Google/i)).not.toBeOnTheScreen();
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
    shopAdmin.id,
  );
  expect(write.mock.calls[0]).toEqual(write.mock.calls[1]);
  expect(useAuthStore.getState().user?.phone).toBe(phone);
  expect(useOrderDraft.getState().items).toEqual(items);
  await user.clear(input);
  await press("Save phone number");
  expect(await screen.findByText("Phone number updated.")).toBeVisible();
  expect(write.mock.calls[2][2].phone).toBeNull();
  expect(useAuthStore.getState().user?.phone).toBeNull();
});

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

it("confirms remote revocation, refreshes sessions and keeps this session active", async () => {
  await open();
  await press("Sign out other sessions");
  await press("Cancel");
  expect(write).not.toHaveBeenCalled();
  await press("Sign out other sessions");
  write.mockResolvedValueOnce(response({ success: true }));
  readAccount.mockResolvedValueOnce(
    response({ ...security, otherSessionCount: 0 }),
  );
  await press("Confirm and sign out others");
  expect(await screen.findByText("No other active sessions.")).toBeVisible();
  expect(write).toHaveBeenCalledWith(
    "/api/users/me/revoke-other-sessions",
    "POST",
    { submissionId: expect.any(String) },
    shopAdmin.id,
  );
  expect(signOutProvider).not.toHaveBeenCalled();
  await press("Sign out on this device");
  await press("Confirm sign-out");
  expect(
    await screen.findByRole("button", { name: "Continue with Google" }),
  ).toBeVisible();
  expect(signOutProvider).toHaveBeenCalledTimes(1);
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
});

it("recovers from a settings load error without exposing a guessed timeout", async () => {
  readSettings.mockRejectedValueOnce(new Error("offline"));
  await open();
  expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
  expect(screen.queryByLabelText(timeoutLabel)).not.toBeOnTheScreen();
  expect(screen.getByLabelText(phoneLabel)).toBeVisible();
  await press("Retry");
  expect(await screen.findByLabelText(timeoutLabel)).toHaveDisplayValue("30");
});
