import "react-native-reanimated";
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from "@testing-library/react-native";
import { Dimensions } from "react-native";
import { onlineManager } from "@tanstack/react-query";
import { router } from "expo-router";
import { renderRouter } from "expo-router/testing-library";
import { orderListItemSchema } from "@sales-app/shared";
import { queryClient } from "../../lib/queryClient";
import { emptyFieldActivity, shopAdmin } from "../../test/shop-fixtures";
import { orderDetail } from "../../test/order-detail";
import { visitDetail, visitRow, visitTeam } from "../../test/visit-detail";

jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../global.css", () => ({}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));

const order = orderListItemSchema.strip().parse(orderDetail);
const metrics = {
  totalRevenue: "236400.15",
  activeSalesmen: 2,
  pendingApprovals: 4,
  totalVisits: 56,
};
const pagination = { ...visitTeam.pagination, limit: 3 };
const empty = { ...pagination, totalCount: 0, totalPages: 0 };
const scope = [shopAdmin.tenantId, shopAdmin.id];
const originalFetch = globalThis.fetch;
const reply = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
const totals = jest.fn();
const orders = jest.fn();
const visits = jest.fn();
let account = shopAdmin;
const open = () => renderRouter("./app", { initialUrl: "/dashboard" });
const press = async (name: string | RegExp) =>
  userEvent
    .setup()
    .press(await screen.findByRole("button", { name, disabled: false }));

beforeEach(() => {
  account = shopAdmin;
  totals.mockImplementation(() => reply(metrics));
  orders.mockImplementation(() => reply({ orders: [order], pagination }));
  visits.mockImplementation(() => reply({ visits: [visitRow], pagination }));
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const { pathname, searchParams } = new URL(String(input));
    if (pathname === "/api/users/me") return reply(account);
    if (pathname === "/api/notifications/unread-count")
      return reply({ unreadCount: 0 });
    if (pathname === "/api/dashboard/metrics")
      return totals(Object.fromEntries(searchParams));
    if (pathname === "/api/shops")
      return reply({ shops: [], pagination: empty });
    if (pathname === "/api/visits/sessions")
      return reply({
        sessions: [],
        visitor: null,
        serverTime: account.createdAt,
        pagination: empty,
      });
    if (pathname === "/api/orders")
      return orders(Object.fromEntries(searchParams));
    if (pathname === "/api/visits")
      return visits(Object.fromEntries(searchParams));
    if (pathname === "/api/orders/" + order.id) return reply(orderDetail);
    if (pathname === "/api/orders/" + order.id + "/signing")
      return reply({
        orderId: order.id,
        status: "not_requested",
        updatedAt: null,
      });
    if (pathname === "/api/visits/" + visitRow.id) return reply(visitDetail);
    throw new Error("Unexpected request " + pathname);
  });
});

it("opens my orders and visit history from Shops with fresh filters even after browsing team refunds", async () => {
  const user = userEvent.setup();
  account = { ...shopAdmin, role: "salesman" };
  totals.mockImplementation(() => reply(emptyFieldActivity));
  orders.mockImplementation(() => reply({ orders: [], pagination: empty }));
  visits.mockImplementation(() => reply({ visits: [], pagination: empty }));
  await renderRouter("./app", { initialUrl: "/field" });
  expect(await screen.findByText("₹0.00")).toBeVisible();
  expect(totals.mock.calls).toEqual([[{}]]);
  expect(orders).not.toHaveBeenCalled();
  expect(visits).not.toHaveBeenCalled();
  await press("My order value, ₹0.00, all time");
  await press("Refund due");
  expect(await screen.findByText("Team refunds")).toBeVisible();
  await user.press(screen.getByLabelText("Shops, tab, 1 of 4"));
  await press("My order value, ₹0.00, all time");
  expect(await screen.findByText("No orders yet")).toBeVisible();
  expect(screen.getByText("My orders")).toBeVisible();
  expect(orders).toHaveBeenLastCalledWith({ page: "1", limit: "10" });
  await user.press(screen.getByLabelText("Shops, tab, 1 of 4"));
  await press("Accepted visits, 0, all time");
  expect(await screen.findByText("No visits recorded yet")).toBeVisible();
  await press("Today");
  await press("Unfinished");
  await user.press(screen.getByLabelText("Shops, tab, 1 of 4"));
  await press("Accepted visits, 0, all time");
  expect(await screen.findByText("No visits recorded yet")).toBeVisible();
  expect(screen.getByRole("button", { name: "History" })).toBeSelected();
  expect(screen.getByRole("button", { name: "All" })).toBeSelected();
  expect(visits).toHaveBeenLastCalledWith({ page: "1", limit: "10" });
});

afterEach(() => {
  onlineManager.setOnline(true);
  queryClient.clear();
  globalThis.fetch = originalFetch;
  [totals, orders, visits].forEach((mock) => mock.mockReset());
  jest.restoreAllMocks();
});

it("keeps the five labeled tabs and the account menu at large phone text sizes", async () => {
  jest.spyOn(Dimensions, "get").mockReturnValue({
    width: 360,
    height: 720,
    scale: 2,
    fontScale: 1.3,
  });
  await open();
  expect(await screen.findByLabelText("Dashboard, tab, 1 of 5")).toBeVisible();
  expect(screen.getByLabelText("Team, tab, 5 of 5")).toBeVisible();
  expect(screen.getByRole("button", { name: "Open side menu" })).toBeVisible();
  expect(
    screen.queryByRole("link", { name: "Navigate to Dashboard" }),
  ).toBeNull();
  await press("Open side menu");
  expect(screen.queryByLabelText("Refresh dashboard")).toBeNull();
  expect(
    screen.getByRole("link", { name: "Navigate to Dashboard" }),
  ).toBeSelected();
  await fireEvent(screen.getByLabelText("Admin navigation"), "requestClose");
  expect(screen.getByLabelText("Refresh dashboard")).toBeVisible();
  expect(screen.queryByLabelText("Admin navigation")).toBeNull();
});

it("pins one keyboard-accessible menu on desktop and keeps the signed-in identity", async () => {
  jest.spyOn(Dimensions, "get").mockReturnValue({
    width: 1280,
    height: 820,
    scale: 1,
    fontScale: 1,
  });
  await open();
  expect(
    await screen.findByRole("link", { name: "Navigate to Dashboard" }),
  ).toBeSelected();
  expect(
    screen.getByRole("link", { name: "Open profile for Owner" }),
  ).toBeVisible();
  expect(screen.queryByLabelText("Dashboard, tab, 1 of 5")).toBeNull();
  expect(screen.queryByLabelText("Open side menu")).toBeNull();
  await userEvent
    .setup()
    .press(screen.getByRole("link", { name: "Navigate to Orders" }));
  expect(await screen.findByLabelText("Search by shop name")).toBeVisible();
});

it("shows the Admin's all-time order value and accepted visits separately from current accounts and pending shops", async () => {
  await open();
  expect(await screen.findByText("₹2,36,400.15")).toBeVisible();
  expect(
    screen.getByRole("heading", {
      name: /Good (morning|afternoon|evening), Owner/,
    }),
  ).toBeVisible();
  expect(screen.getByText("Order value")).toBeVisible();
  expect(screen.getByText(/All time · Excludes cancellations/)).toBeVisible();
  expect(screen.getByText("Active Salesmen")).toBeVisible();
  expect(screen.getByText("Current accounts")).toBeVisible();
  expect(screen.getByText("Accepted visits")).toBeVisible();
  expect(screen.getByText(/All time · GPS or Admin/)).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Shops awaiting approval, 4" }),
  ).toBeEnabled();
  expect(
    screen.queryByText(/online now|this week|%|revenue|total sales/i),
  ).not.toBeOnTheScreen();
  expect(totals.mock.calls).toEqual([[{}]]);
  for (const endpoint of [orders, visits]) {
    expect(endpoint.mock.calls).toEqual([[{ page: "1", limit: "3" }]]);
  }
});

it("opens a recent Order with a working Orders list beneath it, then returns to the dashboard", async () => {
  await open();
  await press(/Order #971E92C5.*Shree General Store.*₹251.00/);
  expect(
    await screen.findByText(orderDetail.items[0].productNameSnapshot),
  ).toBeVisible();
  await press("Back");
  expect(
    await screen.findByRole("button", { name: "Filter orders" }),
  ).toBeEnabled();
  await press("Order review");
  expect(
    await screen.findByRole("button", { name: "Clear filter Order review" }),
  ).toBeVisible();
  await act(() => router.back());
  expect(await screen.findByText("Overview")).toBeVisible();
  await press("View all orders");
  expect(await screen.findByLabelText("Search by shop name")).toBeVisible();
  expect(orders).toHaveBeenLastCalledWith({ page: "1", limit: "10" });
});

it("opens the exact Visit, returns to the overview, and opens full history from View all", async () => {
  await open();
  await press(/View visit at Shree General Store.*Ravi.*Needs review/);
  expect(await screen.findByText(visitDetail.notes!)).toBeVisible();
  await press("Back");
  expect(await screen.findByText("Overview")).toBeVisible();
  await press("View all visits");
  expect(
    await screen.findByRole("button", { name: "Review queue" }),
  ).toBeEnabled();
  expect(visits).toHaveBeenLastCalledWith({ page: "1", limit: "10" });
  await press("Back");
  expect(await screen.findByText("Overview")).toBeVisible();
});

it("distinguishes loading from an empty business, with working destinations at zero", async () => {
  let release!: (result: Response) => void;
  orders.mockReturnValueOnce(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  visits.mockImplementation(() => reply({ visits: [], pagination: empty }));
  totals.mockImplementation(() =>
    reply({
      totalRevenue: "0.00",
      activeSalesmen: 0,
      pendingApprovals: 0,
      totalVisits: 0,
    }),
  );
  await open();
  expect(await screen.findByLabelText("Loading recent orders")).toBeVisible();
  expect(screen.getByRole("button", { name: "Refresh dashboard" })).toBeBusy();
  expect(screen.queryByText("No orders yet")).not.toBeOnTheScreen();
  expect(await screen.findByText("No visits yet")).toBeVisible();
  await act(() => release(reply({ orders: [], pagination: empty })));
  expect(await screen.findByText("No orders yet")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Refresh dashboard" }),
  ).toBeEnabled();
  expect(screen.getByText("₹0.00")).toBeVisible();
  for (const name of [
    "Shops awaiting approval, 0",
    "New Order",
    "View all orders",
    "View all visits",
  ]) {
    expect(screen.getByRole("button", { name })).toBeEnabled();
  }
});

it("retains saved rows on a network failure, retries just that section and marks offline data", async () => {
  await open();
  expect(await screen.findByText("₹251.00")).toBeVisible();
  orders.mockRejectedValueOnce(new TypeError("Offline"));
  await press("Refresh dashboard");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Showing saved orders/,
  );
  expect(screen.getByText("₹251.00")).toBeVisible();
  orders.mockImplementation(() => reply({ orders: [], pagination: empty }));
  await press("Retry");
  expect(await screen.findByText("No orders yet")).toBeVisible();
  expect(totals).toHaveBeenCalledTimes(2);
  expect(visits).toHaveBeenCalledTimes(2);
  await act(() => onlineManager.setOnline(false));
  expect(await screen.findByRole("alert")).toHaveTextContent(/offline/i);
  expect(screen.getByText("₹2,36,400.15")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Refresh dashboard" }),
  ).toBeDisabled();
});

it("shows recent orders and visits as empty only after a successful check", async () => {
  orders.mockImplementation(() => reply({ orders: [], pagination: empty }));
  visits.mockImplementation(() => reply({ visits: [], pagination: empty }));
  await open();
  expect(await screen.findByText("No orders yet")).toBeVisible();
  expect(await screen.findByText("No visits yet")).toBeVisible();

  orders.mockReturnValueOnce(reply({ error: "Orders unavailable" }, 503));
  visits.mockReturnValueOnce(reply({ error: "Visits unavailable" }, 503));
  await press("Refresh dashboard");
  expect(await screen.findByText("Orders unavailable")).toBeVisible();
  expect(await screen.findByText("Visits unavailable")).toBeVisible();
  expect(screen.queryByText(/No (orders|visits) yet/)).not.toBeOnTheScreen();
  expect(screen.queryByText(/Showing saved/)).not.toBeOnTheScreen();
  expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(2);

  await press("Refresh dashboard");
  expect(await screen.findByText("No orders yet")).toBeVisible();
  expect(await screen.findByText("No visits yet")).toBeVisible();
  await act(() => onlineManager.setOnline(false));
  expect(screen.getByRole("alert")).toHaveTextContent(/offline/i);
  expect(screen.queryByText(/No (orders|visits) yet/)).not.toBeOnTheScreen();
});

it("clears private totals and recent rows after a denied refresh", async () => {
  await open();
  expect(await screen.findByText("₹2,36,400.15")).toBeVisible();
  totals.mockImplementation(() => reply({ error: "Forbidden" }, 403));
  await press("Refresh dashboard");
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
  expect(screen.queryByText("₹2,36,400.15")).not.toBeOnTheScreen();
  expect(screen.queryByText(order.shopName)).not.toBeOnTheScreen();
  expect(
    queryClient.getQueryData([...scope, "dashboard", "metrics"]),
  ).toBeUndefined();
  for (const resource of ["visits", "orders"]) {
    expect(
      queryClient.getQueryData([...scope, resource, { page: 1, limit: 3 }]),
    ).toBeUndefined();
  }
});

it("rejects a Salesman dashboard link before any Admin query", async () => {
  globalThis.fetch = jest.fn(async () =>
    reply({ ...shopAdmin, role: "salesman" }),
  );
  await open();
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
  expect(globalThis.fetch).toHaveBeenCalledTimes(1);
});
