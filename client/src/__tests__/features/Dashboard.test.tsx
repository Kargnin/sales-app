import "react-native-reanimated";
import { act, screen, userEvent } from "@testing-library/react-native";
import { onlineManager } from "@tanstack/react-query";
import { router } from "expo-router";
import { renderRouter } from "expo-router/testing-library";
import { orderListItemSchema } from "@sales-app/shared";
import { queryClient } from "../../lib/queryClient";
import { shopAdmin } from "../../test/shop-fixtures";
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
const open = () => renderRouter("./app", { initialUrl: "/dashboard" });
const press = async (name: string | RegExp) =>
  userEvent
    .setup()
    .press(await screen.findByRole("button", { name, disabled: false }));

beforeEach(() => {
  totals.mockImplementation(() => reply(metrics));
  orders.mockImplementation(() => reply({ orders: [order], pagination }));
  visits.mockImplementation(() => reply({ visits: [visitRow], pagination }));
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const { pathname, searchParams } = new URL(String(input));
    if (pathname === "/api/users/me") return reply(shopAdmin);
    if (pathname === "/api/notifications/unread-count")
      return reply({ unreadCount: 0 });
    if (pathname === "/api/dashboard/metrics")
      return totals(Object.fromEntries(searchParams));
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

afterEach(() => {
  onlineManager.setOnline(true);
  queryClient.clear();
  globalThis.fetch = originalFetch;
  [totals, orders, visits].forEach((mock) => mock.mockReset());
});

it("shows the Admin's all-time order value and accepted visits separately from current accounts and pending shops", async () => {
  await open();
  expect(await screen.findByText("₹236400.15")).toBeVisible();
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
  expect(screen.queryByText("No orders yet")).not.toBeOnTheScreen();
  expect(await screen.findByText("No visits yet")).toBeVisible();
  await act(() => release(reply({ orders: [], pagination: empty })));
  expect(await screen.findByText("No orders yet")).toBeVisible();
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
  expect(screen.getByText("₹236400.15")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Refresh dashboard" }),
  ).toBeDisabled();
});

it("clears private totals and recent rows after a denied refresh", async () => {
  await open();
  expect(await screen.findByText("₹236400.15")).toBeVisible();
  totals.mockImplementation(() => reply({ error: "Forbidden" }, 403));
  await press("Refresh dashboard");
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
  expect(screen.queryByText("₹236400.15")).not.toBeOnTheScreen();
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
