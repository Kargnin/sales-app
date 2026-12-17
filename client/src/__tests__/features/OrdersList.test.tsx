import "react-native-reanimated";
import { act, screen, userEvent, waitFor } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import { router } from "expo-router";
import { orderListItemSchema } from "@sales-app/shared";
import { queryClient } from "../../lib/queryClient";
import { useOrderDraft } from "../../stores/orderDraft";
import {
  pendingReview,
  shopAdmin,
  store,
  bakery,
} from "../../test/shop-fixtures";
import { orderDetail } from "../../test/order-detail";

jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.mock("expo-file-system", () => ({
  Paths: { document: "document", cache: "cache" },
  Directory: class {
    exists = false;
    create() {}
  },
  File: class {
    exists = false;
  },
}));
jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../global.css", () => ({}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));

const order = orderListItemSchema.strip().parse(orderDetail);
const { pagination } = pendingReview;
const cursor = "c".repeat(80);
const main = "/api/orders";
const submissionId = "71009671-c61e-4885-9395-314a9c3c9a65";
const originalFetch = globalThis.fetch;
const list = jest.fn();
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

beforeEach(() => {
  list.mockImplementation(() => reply({ orders: [order], pagination }));
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const { pathname, searchParams } = new URL(String(input));
    if (pathname === "/api/users/me") return reply(shopAdmin);
    if (pathname === "/api/notifications/unread-count")
      return reply({ unreadCount: 0 });
    if (pathname === main) return list(Object.fromEntries(searchParams));
    if (pathname === main + "/submissions/" + submissionId)
      return reply({ submissionId, orderId: order.id });
    if (pathname === main + "/" + order.id) return reply(orderDetail);
    if (pathname === "/api/shops")
      return reply({
        shops: [store, { ...bakery, approvalStatus: "pending_approval" }],
        pagination,
      });
    if (pathname === "/api/shops/" + store.id) return reply(store);
    if (pathname === "/api/products")
      return reply({ products: [], pagination });
    if (pathname === "/api/dashboard/metrics")
      return reply({
        totalRevenue: "251.00",
        totalVisits: 0,
        activeSalesmen: 1,
        pendingApprovals: 1,
      });
    if (pathname === "/api/visits") return reply({ visits: [], pagination });
    throw new Error("Unexpected request " + pathname);
  });
});
afterEach(() => {
  queryClient.clear();
  globalThis.fetch = originalFetch;
  list.mockReset();
});

it("keeps the selected queue, Shop prefix and cursor on return from an Order, and resets the page on filter change", async () => {
  const user = userEvent.setup();
  list.mockImplementation(({ cursor: token, status }: Record<string, string>) =>
    reply({
      orders: [
        {
          ...order,
          ...(status === "cancellation" && {
            activeHolds: ["cancellation"],
            cancellationRequest: "pending",
            fulfilmentStage: "preparing",
          }),
        },
      ],
      pagination: {
        ...pagination,
        totalPages: 2,
        totalCount: 11,
        currentPage: token ? 2 : 1,
        nextCursor: token ? null : cursor,
      },
    }),
  );
  await renderRouter("./app", { initialUrl: "/orders" });
  await user.press(await button("Cancellation requests"));
  await user.paste(screen.getByLabelText("Search by shop name"), " Shree ");
  const filters = { limit: "10", status: "cancellation", search: "Shree" };
  await waitFor(() =>
    expect(list).toHaveBeenLastCalledWith({ page: "1", ...filters }),
  );
  await user.press(await button("Next"));
  expect(await screen.findByText("Page 2 of 2")).toBeVisible();
  expect(list).toHaveBeenLastCalledWith({ cursor, ...filters });
  await user.press(
    await button(/Order #.*Preparing.*Cancellation request.*Unpaid/),
  );
  expect(
    await screen.findByText(orderDetail.items[0].productNameSnapshot),
  ).toBeVisible();
  await user.press(await button("Back"));
  expect(await screen.findByText("Page 2 of 2")).toBeVisible();
  expect(screen.getByLabelText("Search by shop name")).toHaveDisplayValue(
    " Shree ",
  );
  await user.press(await button("Clear filter Cancellation requests"));
  await user.press(await button("Order review"));
  expect(list).toHaveBeenLastCalledWith({
    page: "1",
    ...filters,
    status: "order_review",
  });
});

it("sends one server status and displays retained payment history separately from the refund due", async () => {
  const user = userEvent.setup();
  list.mockImplementation(({ status }: { status?: string }) =>
    reply({
      orders:
        status === "partially_refunded"
          ? [
              {
                ...order,
                cancelledAt: order.createdAt,
                paymentStatus: "partially_paid",
                paidAmount: "100.00",
                outstandingAmount: "0.00",
                refundStatus: "partially_refunded",
                refundedAmount: "25.00",
                refundDue: "75.00",
              },
            ]
          : [],
      pagination,
    }),
  );
  await renderRouter("./app", { initialUrl: "/orders" });
  expect(await screen.findByText("No orders yet")).toBeVisible();
  await user.press(await button("Filter orders"));
  for (const label of [
    "Paid",
    "Partially paid",
    "Unpaid",
    "Pending collection",
    "Refund due",
    "Partially refunded",
    "Refunded",
  ]) {
    expect(await button("Filter " + label)).toBeEnabled();
  }
  await user.press(await button("Filter Partially refunded"));
  await user.press(await button("Apply filters"));
  expect(list).toHaveBeenLastCalledWith({
    page: "1",
    limit: "10",
    status: "partially_refunded",
  });
  expect(
    await button(
      /Cancelled.*Partially paid.*Partially refunded.*₹75.00 to return/,
    ),
  ).toBeVisible();
  await user.press(await button("Filter orders"));
  await user.press(await button("Filter Pending collection"));
  await user.press(await button("Apply filters"));
  expect(await screen.findByText("No matching orders")).toBeVisible();
  expect(list).toHaveBeenLastCalledWith({
    page: "1",
    limit: "10",
    status: "pending_collection",
  });
});

it("lets an Admin start from an approved Shop but keeps pending Shops on the approval path", async () => {
  const user = userEvent.setup();
  await renderRouter("./app", { initialUrl: "/shops" });
  expect(await button(`Review ${bakery.name}`)).toBeEnabled();
  expect(
    screen.queryByRole("button", { name: `New order for ${bakery.name}` }),
  ).not.toBeOnTheScreen();
  await user.press(await button(`New order for ${store.name}`));
  expect(await button("Change shop")).toBeVisible();
  expect(screen.getByText(store.name)).toBeVisible();
  expect(screen.getByLabelText("Search products by name")).toBeVisible();
  await act(() => router.back());
  expect(await button("Filter orders")).toBeVisible();
  await act(() => router.back());
  expect(await button(`New order for ${store.name}`)).toBeVisible();
});

it("starts with Shop selection when opened from the dashboard", async () => {
  const user = userEvent.setup();
  await renderRouter("./app", { initialUrl: "/dashboard" });
  await user.press(await button("New Order"));
  expect(await screen.findByText("Approved shops")).toBeVisible();
  expect(await button(/^Select Shree/)).toBeEnabled();
});

it("keeps the list below an Order opened from Shop details", async () => {
  const user = userEvent.setup();
  await renderRouter("./app", { initialUrl: "/shops/" + store.id });
  await user.press(await button("New Order"));
  expect(await button("Change shop")).toBeVisible();
  await act(() => router.back());
  expect(await button("Filter orders")).toBeVisible();
  await act(() => router.back());
  expect(await screen.findByText("Business information")).toBeVisible();
});

it("keeps the Orders list reachable after recovering a Dashboard submission before the first Orders tab visit", async () => {
  const user = userEvent.setup();
  await renderRouter("./app", { initialUrl: "/dashboard" });
  await screen.findByText("Overview");
  await act(() => useOrderDraft.setState({ submissionId }));
  await user.press(await button("Check submission"));
  await screen.findByText("Submission unconfirmed");
  await user.press(await button("Check submission"));
  expect(
    await screen.findByText(orderDetail.items[0].productNameSnapshot),
  ).toBeVisible();
  await user.press(await button("Back"));
  expect(await button("Filter orders")).toBeVisible();
  await act(() => router.back());
  expect(await screen.findByText("Overview")).toBeVisible();
  await user.press(await screen.findByLabelText(/^Orders, tab/));
  expect(await button("Filter orders")).toBeVisible();
});

it("places the list beneath a cold Order detail link", async () => {
  await renderRouter("./app", { initialUrl: "/orders/" + order.id });
  expect(
    await screen.findByText(orderDetail.items[0].productNameSnapshot),
  ).toBeVisible();
  await act(() => router.back());
  expect(await button("Filter orders")).toBeVisible();
});
