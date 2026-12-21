import "react-native-reanimated";
import { act, screen, userEvent, waitFor } from "@testing-library/react-native";
import { focusManager, onlineManager } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import { router } from "expo-router";
import {
  salesmanOrderDetailSchema,
  type Notification,
  type NotificationList,
} from "@sales-app/shared";
import { queryClient } from "../../lib/queryClient";
import { useAuthStore } from "../../stores/authStore";
import { shopAdmin, store, pendingReview } from "../../test/shop-fixtures";
import { orderDetail } from "../../test/order-detail";

jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../global.css", () => ({}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));

const notice: Notification = {
  id: "8c757778-1dd5-4dd6-bb14-78d96a790bf5",
  title: "Shop needs approval",
  message: store.name + " has been submitted for review.",
  type: "shop_approval",
  destination: "shop_review",
  relatedEntityId: store.id,
  createdAt: store.createdAt,
  isRead: false,
};
const first: NotificationList = {
  notifications: [notice],
  unreadCount: 1,
  readThrough: "a".repeat(64),
  pagination: {
    currentPage: 1,
    totalCount: 1,
    totalPages: 1,
    limit: 10,
    nextCursor: null,
  },
};
const empty = {
  ...first,
  notifications: [],
  unreadCount: 0,
  pagination: { ...first.pagination, totalCount: 0, totalPages: 0 },
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const originalFetch = globalThis.fetch;
const list = jest.fn();
const count = jest.fn();
const patch = jest.fn();
const session = jest.fn();
const readOrder = jest.fn();
const button = (name: string | RegExp) => screen.findByRole("button", { name });

beforeEach(() => {
  session.mockReturnValue(shopAdmin);
  readOrder.mockReturnValue(orderDetail);
  list.mockImplementation(() => reply(first));
  count.mockReturnValue(1);
  globalThis.fetch = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const path = url.pathname;
      if (path === "/api/users/me") return reply(session());
      if (path === "/api/notifications/unread-count")
        return reply({ unreadCount: count() });
      if (path === "/api/notifications") return list(url.searchParams);
      if (path === "/api/orders/" + orderDetail.id) return reply(readOrder());
      if (path === "/api/orders/" + orderDetail.id + "/signing")
        return reply({
          orderId: orderDetail.id,
          status: "disabled",
          updatedAt: null,
        });
      if (init?.method === "PATCH") return patch(path, init.body);
      if (path === "/api/shops/" + store.id + "/review")
        return reply(pendingReview);
      if (path === "/api/dashboard/metrics")
        return reply({
          totalRevenue: "0.00",
          activeSalesmen: 1,
          pendingApprovals: 1,
          totalVisits: 0,
        });
      if (path === "/api/shops")
        return reply({ shops: [], pagination: empty.pagination });
      if (path === "/api/orders")
        return reply({ orders: [], pagination: empty.pagination });
      if (path === "/api/visits")
        return reply({ visits: [], pagination: empty.pagination });
      if (path === "/api/visits/sessions")
        return reply({
          sessions: [],
          pagination: empty.pagination,
          serverTime: store.createdAt,
          visitor: null,
        });
      throw new Error("Unexpected request " + path);
    },
  );
});

afterEach(() => {
  queryClient.clear();
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
  globalThis.fetch = originalFetch;
  [list, count, patch, session, readOrder].forEach((mock) => mock.mockReset());
});

it("opens the inbox from the bell, follows a Shop link and returns to the source with a fresh count", async () => {
  const user = userEvent.setup();
  count.mockReturnValueOnce(123).mockReturnValue(0);
  await renderRouter("./app", { initialUrl: "/dashboard" });
  const bell = await button("Notifications, 123 unread");
  expect(bell).toHaveTextContent(/99\+$/);
  await user.press(bell);
  expect(await screen.findByText(notice.message)).toBeVisible();
  expect(screen.getByLabelText("Unread, " + notice.title)).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /Notifications,/ }),
  ).not.toBeOnTheScreen();
  await user.press(await button("Review shop"));
  expect(await screen.findByText("Pending Approval")).toBeVisible();
  expect(screen.getByText(store.name)).toBeVisible();
  expect(await button("Approve")).toBeEnabled();
  await act(() => router.back());
  expect(await screen.findByText(notice.message)).toBeVisible();
  expect(list).toHaveBeenCalledTimes(2);
  await user.press(await button("Back"));
  expect(await screen.findByText("Overview")).toBeVisible();
  expect(await button("Notifications, 0 unread")).not.toHaveTextContent(/0$/);
});

const salesman = { ...shopAdmin, role: "salesman" };
const approved = {
  ...notice,
  destination: "shop_detail",
  title: "Shop approved",
  message: store.name + " is available.",
} as const;

it("opens the Salesman inbox from Shops without linking to Admin screens", async () => {
  const user = userEvent.setup();
  session.mockReturnValue(salesman);
  readOrder.mockReturnValue(
    salesmanOrderDetailSchema.strip().parse({
      ...orderDetail,
      shopAvailable: true,
      fulfilmentStage: "dispatched",
      history: orderDetail.history.map(
        ({ actorUserId, reason, ...entry }) => entry,
      ),
    }),
  );
  list.mockImplementation(() =>
    reply({
      ...first,
      notifications: [
        approved,
        {
          ...notice,
          id: store.id,
          type: "order_status",
          destination: "order_detail",
          relatedEntityId: orderDetail.id,
          title: "Order dispatched",
        },
        {
          ...notice,
          id: orderDetail.id,
          type: "visit_status",
          destination: "visit_detail",
          title: "Visit approved",
        },
      ],
      unreadCount: 3,
      pagination: { ...first.pagination, totalCount: 3 },
    }),
  );
  count.mockReturnValue(3);
  await renderRouter("./app", { initialUrl: "/" });
  expect(await button("Available Shops")).toBeSelected();
  expect(list).not.toHaveBeenCalled();
  await user.press(await button("Notifications, 3 unread"));
  expect(await screen.findByText(approved.message)).toBeVisible();
  expect(await button("View shop")).toBeEnabled();
  expect(await screen.findByText("3 unread")).toBeVisible();
  expect(screen.getByText("Order dispatched")).toBeVisible();
  expect(screen.getByText("Visit approved")).toBeVisible();
  expect(await button("View visit")).toBeEnabled();
  expect(
    screen.queryByRole("button", {
      name: /Review shop/,
    }),
  ).not.toBeOnTheScreen();
  expect(await button("Mark all as read")).toBeEnabled();
  await user.press(await button("View order"));
  expect(await screen.findByText("Dispatched · Current")).toBeVisible();
  expect(
    screen.getByText("Created by you · " + salesman.username),
  ).toBeVisible();
  await user.press(await button("Back"));
  expect(await screen.findByText("Order dispatched")).toBeVisible();
  await user.press(await button("Back"));
  expect(await button("Available Shops")).toBeSelected();
  expect(patch).not.toHaveBeenCalled();
});

it("returns to the field from an inbox deep link and disables changes while offline", async () => {
  const user = userEvent.setup();
  session.mockReturnValue(salesman);
  list.mockImplementation(() => reply({ ...first, notifications: [approved] }));
  await renderRouter("./app", { initialUrl: "/notifications" });
  const mark = await button("Mark as read");
  await act(() => onlineManager.setOnline(false));
  expect(mark).toBeDisabled();
  expect(await button("Mark all as read")).toBeDisabled();
  await act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  expect(patch).not.toHaveBeenCalled();
  await user.press(await button("Go to home"));
  expect(await button("Available Shops")).toBeSelected();
});

it("hides the unread badge and waits to read an uncached inbox until reconnect", async () => {
  const user = userEvent.setup();
  session.mockReturnValue(salesman);
  list.mockImplementation(() => reply({ ...first, notifications: [approved] }));
  await renderRouter("./app", { initialUrl: "/field" });
  await button("Notifications, 1 unread");
  await act(() => onlineManager.setOnline(false));
  const bell = await button("Notifications, unread count unavailable");
  expect(bell).not.toHaveTextContent(/1$/);
  await user.press(bell);
  expect(
    await screen.findByText("Reconnect to load notifications."),
  ).toBeVisible();
  expect(
    screen.queryByLabelText("Loading notifications"),
  ).not.toBeOnTheScreen();
  expect(screen.queryByText("No notifications yet")).not.toBeOnTheScreen();
  expect(list).not.toHaveBeenCalled();
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByText(approved.message)).toBeVisible();
  expect(list).toHaveBeenCalledTimes(1);
});

it("rejects a mixed-role response before rendering either Visit intent in the Admin inbox", async () => {
  list.mockResolvedValueOnce(
    reply({
      ...first,
      notifications: [
        { ...notice, type: "visit_status", destination: "visit_review" },
        {
          ...notice,
          id: store.id,
          type: "visit_status",
          destination: "visit_detail",
        },
      ],
    }),
  );
  await renderRouter("./app", { initialUrl: "/notifications" });
  expect(await button("Retry")).toBeEnabled();
  expect(
    screen.queryByRole("button", { name: "View visit" }),
  ).not.toBeOnTheScreen();
  expect(
    queryClient.getQueryData([
      shopAdmin.tenantId,
      shopAdmin.id,
      "notifications",
      { page: 1 },
    ]),
  ).toBeUndefined();
});

it("keeps Admin-only notifications out of the field inbox and recovers on retry", async () => {
  const user = userEvent.setup();
  session.mockReturnValue(salesman);
  list
    .mockResolvedValueOnce(reply(first))
    .mockResolvedValueOnce(
      reply({
        ...first,
        notifications: [
          { ...notice, type: "new_order", destination: "order_detail" },
        ],
      }),
    )
    .mockResolvedValueOnce(reply({ ...first, notifications: [approved] }));
  await renderRouter("./app", { initialUrl: "/notifications" });
  for (let attempt = 0; attempt < 2; attempt++) {
    const retry = await button("Retry");
    expect(screen.queryByText(notice.message)).not.toBeOnTheScreen();
    expect(
      screen.queryByRole("button", {
        name: /Review shop|View order|Mark as read/,
      }),
    ).not.toBeOnTheScreen();
    await user.press(retry);
  }
  expect(await button("View shop")).toBeEnabled();
  expect(await button("Mark all as read")).toBeEnabled();
});

it("blocks the inbox while verifying identity and discards saved notices when access is denied", async () => {
  const user = userEvent.setup();
  session.mockReturnValue(salesman);
  let resolveSession!: (value: Response) => void;
  const identity = new Promise<Response>((resolve) => {
    resolveSession = resolve;
  });
  jest.mocked(globalThis.fetch).mockReturnValueOnce(identity);
  list
    .mockResolvedValueOnce(reply({ ...first, notifications: [approved] }))
    .mockResolvedValueOnce(reply({ error: "Forbidden" }, 403));
  await renderRouter("./app", { initialUrl: "/notifications" });
  expect(
    screen.getByRole("status", { name: "Checking your session" }),
  ).toBeVisible();
  expect(screen.queryByText("Notifications")).not.toBeOnTheScreen();
  expect(list).not.toHaveBeenCalled();
  await act(() => resolveSession(reply(salesman)));
  expect(await screen.findByText(approved.message)).toBeVisible();
  await user.press(await button("Refresh"));
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
  expect(screen.queryByText(approved.message)).not.toBeOnTheScreen();
  expect(
    queryClient.getQueriesData({
      queryKey: [salesman.tenantId, salesman.id, "notifications"],
    }),
  ).toEqual([]);
});

it("keeps a field session through a failed refresh and clears the shell on expiry", async () => {
  const user = userEvent.setup();
  session.mockReturnValue(salesman);
  list
    .mockResolvedValueOnce(reply({ ...first, notifications: [approved] }))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(reply(empty))
    .mockResolvedValueOnce(reply({ error: "Expired" }, 401));
  await renderRouter("./app", { initialUrl: "/notifications" });
  expect(await screen.findByText(approved.message)).toBeVisible();
  await user.press(await button("Refresh"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /saved notifications/,
  );
  expect(screen.getByText(approved.message)).toBeVisible();
  expect(await button("Mark as read")).toBeDisabled();
  await user.press(await button("Retry"));
  expect(await screen.findByText("No notifications yet")).toBeVisible();
  expect(session).toHaveBeenCalledTimes(1);
  await user.press(await button("Refresh"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /session is no longer active/i,
  );
  expect(screen.queryByText("Notifications")).not.toBeOnTheScreen();
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
});

it("opens the linked Order from the inbox and returns without marking it read", async () => {
  const user = userEvent.setup();
  list.mockImplementation(() =>
    reply({
      ...first,
      notifications: [
        {
          ...notice,
          type: "order_status",
          destination: "order_detail",
          relatedEntityId: orderDetail.id,
          title: "Retailer requested cancellation",
          message: "Review the retailer’s request.",
        },
      ],
    }),
  );
  await renderRouter("./app", { initialUrl: "/notifications" });
  await user.press(await button("View order"));
  expect(
    await screen.findByText(orderDetail.items[0].productNameSnapshot),
  ).toBeVisible();
  await user.press(await button("Back"));
  expect(
    await screen.findByText("Review the retailer’s request."),
  ).toBeVisible();
  expect(patch).not.toHaveBeenCalled();
});

it("keeps an unread row pending until the server acknowledges and never replays an offline write", async () => {
  const user = userEvent.setup();
  let acknowledge!: (result: Response) => void;
  patch.mockReturnValue(
    new Promise((resolve) => {
      acknowledge = resolve;
    }),
  );
  await renderRouter("./app", { initialUrl: "/notifications" });
  const mark = await button("Mark as read");
  await act(() => onlineManager.setOnline(false));
  expect(mark).toBeDisabled();
  await act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  expect(patch).not.toHaveBeenCalled();
  await user.press(
    await screen.findByRole("button", {
      name: "Mark as read",
      disabled: false,
    }),
  );
  expect(patch).toHaveBeenCalledWith(
    "/api/notifications/" + notice.id + "/read",
    undefined,
  );
  expect(screen.getByLabelText("Unread, " + notice.title)).toBeVisible();
  expect(mark).toBeDisabled();
  list.mockImplementation(() =>
    reply({
      ...first,
      unreadCount: 0,
      notifications: [{ ...notice, isRead: true }],
    }),
  );
  await act(() => acknowledge(reply({ success: true })));
  expect(await screen.findByText("0 unread")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Mark as read" }),
  ).not.toBeOnTheScreen();
});

it("continues a bounded mark-all with its original cutoff, including after a lost response", async () => {
  const user = userEvent.setup();
  patch
    .mockResolvedValueOnce(reply({ success: true, hasMore: true }))
    .mockRejectedValueOnce(new Error("lost response"))
    .mockResolvedValueOnce(reply({ success: true, hasMore: false }));
  list
    .mockResolvedValueOnce(
      reply({
        ...first,
        pagination: {
          ...first.pagination,
          totalCount: 11,
          totalPages: 2,
          nextCursor: "c".repeat(64),
        },
      }),
    )
    .mockResolvedValueOnce(
      reply({
        ...first,
        readThrough: "b".repeat(64),
        pagination: {
          ...first.pagination,
          totalCount: 11,
          totalPages: 2,
          currentPage: 2,
        },
      }),
    )
    .mockImplementation(() => reply({ ...first, readThrough: "b".repeat(64) }));
  await renderRouter("./app", { initialUrl: "/notifications" });
  await user.press(await button("Next"));
  expect(await screen.findByText("Page 2 of 2")).toBeVisible();
  await user.press(await button("Mark all as read"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /couldn’t confirm/i,
  );
  expect(patch).toHaveBeenCalledTimes(2);
  await user.press(await button("Retry"));
  await waitFor(() => expect(patch).toHaveBeenCalledTimes(3));
  for (const [path, body] of patch.mock.calls) {
    expect(path).toBe("/api/notifications/mark-all-read");
    expect(JSON.parse(body)).toEqual({ readThrough: first.readThrough });
  }
  await waitFor(() =>
    expect(screen.queryByRole("alert")).not.toBeOnTheScreen(),
  );
  expect(screen.getByText("1 unread")).toBeVisible();
});

it("uses cursors, links Orders, retains saved data on network failure and hides it on denial", async () => {
  const user = userEvent.setup();
  const nextCursor = "c".repeat(64);
  const pagination = { ...first.pagination, totalCount: 11, totalPages: 2 };
  list
    .mockResolvedValueOnce(
      reply({ ...first, pagination: { ...pagination, nextCursor } }),
    )
    .mockResolvedValueOnce(
      reply({
        ...first,
        notifications: [
          {
            ...notice,
            type: "new_order",
            destination: "order_detail",
            title: "New order",
            message: "Order submitted.",
          },
        ],
        pagination: { ...pagination, currentPage: 2 },
      }),
    )
    .mockRejectedValueOnce(new Error("connection lost"))
    .mockResolvedValueOnce(reply({ error: "Forbidden" }, 403));
  await renderRouter("./app", { initialUrl: "/notifications" });
  await user.press(await button("Next"));
  expect(await screen.findByText("Order submitted.")).toBeVisible();
  expect(list.mock.calls[1][0].get("cursor")).toBe(nextCursor);
  expect(await button("View order")).toBeEnabled();
  await act(() => focusManager.setFocused(false));
  await act(() => focusManager.setFocused(true));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /saved notifications/i,
  );
  expect(screen.getByText("Order submitted.")).toBeVisible();
  await user.press(await button("Retry"));
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
  expect(screen.queryByText("Order submitted.")).not.toBeOnTheScreen();
  expect(
    queryClient.getQueriesData({
      queryKey: [shopAdmin.tenantId, shopAdmin.id, "notifications"],
    }),
  ).toEqual([]);
});

it("clears the previous Admin's inbox before an account switch resolves", async () => {
  await renderRouter("./app", { initialUrl: "/notifications" });
  expect(await screen.findByText(notice.message)).toBeVisible();
  const next = { ...shopAdmin, id: notice.id, tenantId: store.id };
  session.mockReturnValue(next);
  list.mockResolvedValueOnce(reply(empty));
  await act(() => useAuthStore.getState().login("google"));
  expect(await screen.findByText("No notifications yet")).toBeVisible();
  expect(screen.queryByText(notice.message)).not.toBeOnTheScreen();
  expect(
    queryClient.getQueriesData({
      queryKey: [shopAdmin.tenantId, shopAdmin.id],
    }),
  ).toEqual([]);
  expect(
    queryClient.getQueryData([
      next.tenantId,
      next.id,
      "notifications",
      { page: 1 },
    ]),
  ).toEqual(empty);
});

it("distinguishes loading, first-load failure and empty results, then refreshes manually", async () => {
  const user = userEvent.setup();
  let finish!: (result: Response) => void;
  list
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce(reply(empty));
  await renderRouter("./app", { initialUrl: "/notifications" });
  expect(await screen.findByLabelText("Loading notifications")).toBeVisible();
  expect(screen.queryByText("No notifications yet")).not.toBeOnTheScreen();
  await act(() => finish(reply({ error: "Unavailable" }, 503)));
  await user.press(await button("Retry"));
  expect(await screen.findByText("No notifications yet")).toBeVisible();
  list.mockResolvedValueOnce(reply({ error: "Unavailable" }, 503));
  await user.press(await button("Refresh"));
  expect(await button("Retry")).toBeEnabled();
  expect(screen.queryByText("No notifications yet")).not.toBeOnTheScreen();
  expect(screen.queryByText("0 unread")).not.toBeOnTheScreen();
  expect(
    screen.queryByLabelText("Loading notifications"),
  ).not.toBeOnTheScreen();
  await user.press(await button("Retry"));
  expect(await screen.findByText(notice.message)).toBeVisible();
});
