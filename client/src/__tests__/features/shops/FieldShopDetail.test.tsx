import "react-native-reanimated";
import { Linking } from "react-native";
import { act, screen, userEvent } from "@testing-library/react-native";
import { onlineManager } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import { queryClient } from "../../../lib/queryClient";
import { pendingReview, shopAdmin, store } from "../../../test/shop-fixtures";

jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../../global.css", () => ({}));
jest.mock("../../../lib/constants", () => ({
  API_BASE_URL: "https://api.test",
}));

const initialUrl = `/field/shops/${store.id}`;
const salesman = {
  ...shopAdmin,
  id: "8c757778-1dd5-4dd6-bb14-78d96a790bf5",
  role: "salesman",
};
const own = {
  ...store,
  registeredByUserId: salesman.id,
  rejectionReason: null,
};
const reason = "Correct the phone number";
const rejected = {
  ...own,
  approvalStatus: "rejected",
  rejectionReason: reason,
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const originalFetch = globalThis.fetch;
const read = jest.fn();
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const contacts = /^(Call |WhatsApp |Directions to )/;

beforeEach(() => {
  jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  read.mockImplementation(() => reply(store));
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const { pathname } = new URL(String(input));
    if (pathname === "/api/users/me") return reply(salesman);
    if (pathname === "/api/notifications")
      return reply({
        notifications: [
          {
            id: "e6e07ccb-b5ec-4e1a-8425-991ea12c85b6",
            type: "shop_approval",
            destination: "shop_detail",
            title: "Shop rejected",
            message: store.name + " was rejected.",
            relatedEntityId: store.id,
            createdAt: store.createdAt,
            isRead: false,
          },
        ],
        unreadCount: 1,
        readThrough: "a".repeat(64),
        pagination: pendingReview.pagination,
      });
    return read(pathname);
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  queryClient.clear();
  onlineManager.setOnline(true);
  globalThis.fetch = originalFetch;
  read.mockReset();
});

it("opens another registrant’s available shop and hands off only the requested action", async () => {
  const user = userEvent.setup();
  await renderRouter("./app", { initialUrl });
  expect(
    await screen.findByRole("heading", { name: store.name }),
  ).toBeVisible();
  expect(read).toHaveBeenCalledWith("/api/shops/" + store.id);
  expect(screen.getByText("Approved")).toBeVisible();
  expect(screen.getByText(store.primaryPhone)).toBeVisible();
  expect(screen.getByText("Untrusted location")).toBeVisible();
  expect(screen.getByTestId("shop-marker-" + store.id)).toBeVisible();
  expect(
    screen.queryByRole("button", {
      name: /Review|Edit|Archive|Confirm location|New Order|Approval history/,
    }),
  ).not.toBeOnTheScreen();
  expect(Linking.openURL).not.toHaveBeenCalled();
  jest
    .mocked(Linking.openURL)
    .mockRejectedValueOnce(new Error("No phone handler"));
  await user.press(await button("Call " + store.name));
  expect(await screen.findByRole("alert")).toHaveTextContent(/Couldn’t open/);
  await user.press(await button("WhatsApp " + store.name));
  expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  await user.press(await button("Directions to " + store.name));
  expect(jest.mocked(Linking.openURL).mock.calls).toEqual([
    ["tel:+919876543210"],
    ["https://wa.me/919876543210"],
    ["https://www.google.com/maps/dir/?api=1&destination=19.119697,72.84642"],
  ]);
}, 15000);

it("resolves the inbox to the current submission and returns to the same unread notice", async () => {
  const user = userEvent.setup();
  read
    .mockResolvedValueOnce(reply(rejected))
    .mockResolvedValueOnce(
      reply({ ...own, approvalStatus: "pending_approval" }),
    )
    .mockResolvedValueOnce(reply(own));
  await renderRouter("./app", { initialUrl: "/notifications" });
  await user.press(await button("View shop"));
  expect(await screen.findByText(reason)).toBeVisible();
  expect(read).toHaveBeenCalledWith("/api/shops/submissions/" + store.id);
  expect(
    screen.queryByRole("button", { name: contacts }),
  ).not.toBeOnTheScreen();
  await user.press(await button("Refresh"));
  expect(await screen.findByText("Pending Approval")).toBeVisible();
  expect(screen.queryByText(reason)).not.toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: contacts }),
  ).not.toBeOnTheScreen();
  await user.press(await button("Refresh"));
  expect(await screen.findByText("Approved")).toBeVisible();
  expect(await button("Call " + store.name)).toBeEnabled();
  await user.press(await button("Back"));
  expect(await screen.findByLabelText("Unread, Shop rejected")).toBeVisible();
  expect(read).toHaveBeenCalledTimes(3);
});

it("hides actions until refresh succeeds and removes cached details after archive", async () => {
  const user = userEvent.setup();
  let finish!: (result: Response) => void;
  read
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockRejectedValueOnce(new TypeError("network error"))
    .mockResolvedValueOnce(reply(store))
    .mockResolvedValueOnce(reply({ error: "Shop not found" }, 404));
  await renderRouter("./app", { initialUrl });
  expect(await screen.findByLabelText("Loading shop")).toBeVisible();
  await act(() => finish(reply(store)));
  expect(await button("Call " + store.name)).toBeEnabled();
  await act(() => onlineManager.setOnline(false));
  expect(await screen.findByRole("alert")).toHaveTextContent(/offline/);
  expect(
    screen.queryByRole("button", { name: contacts }),
  ).not.toBeOnTheScreen();
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByText(/Showing saved shop details/)).toBeVisible();
  expect(screen.getByText(store.name)).toBeVisible();
  expect(
    screen.queryByRole("button", { name: contacts }),
  ).not.toBeOnTheScreen();
  await user.press(await button("Retry"));
  expect(await button("Call " + store.name)).toBeEnabled();
  await user.press(await button("Refresh"));
  expect(await screen.findByText("This shop is unavailable.")).toBeVisible();
  expect(screen.queryByText(store.primaryPhone)).not.toBeOnTheScreen();
  expect(
    queryClient.getQueryData([
      salesman.tenantId,
      salesman.id,
      "shops",
      store.id,
    ]),
  ).toBeUndefined();
});

it("rejects someone else’s submission even when the response has a valid shape", async () => {
  read.mockResolvedValueOnce(
    reply({ ...rejected, registeredByUserId: shopAdmin.id }),
  );
  await renderRouter("./app", {
    initialUrl: initialUrl + "?source=submissions",
  });
  expect(await button("Retry")).toBeEnabled();
  expect(screen.queryByText(reason)).not.toBeOnTheScreen();
  expect(screen.queryByText(store.primaryPhone)).not.toBeOnTheScreen();
});

it("blocks Admin deep links before reading and lets the user sign out", async () => {
  const user = userEvent.setup();
  jest.mocked(globalThis.fetch).mockResolvedValueOnce(reply(shopAdmin));
  await renderRouter("./app", { initialUrl });
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
  expect(read).not.toHaveBeenCalled();
  await user.press(await button("Sign out"));
  expect(await button("Continue with Google")).toBeVisible();
});

it("drops private Shop details on session expiry", async () => {
  const user = userEvent.setup();
  await renderRouter("./app", { initialUrl });
  expect(await screen.findByText(store.primaryPhone)).toBeVisible();
  read.mockResolvedValueOnce(reply({ error: "Expired" }, 401));
  await user.press(await button("Refresh"));
  expect(await button("Continue with Google")).toBeVisible();
  expect(screen.queryByText(store.primaryPhone)).not.toBeOnTheScreen();
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
});
