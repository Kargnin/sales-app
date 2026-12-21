import "react-native-reanimated";
import { act, screen, userEvent, waitFor } from "@testing-library/react-native";
import { onlineManager } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import { Share } from "react-native";
import { setStringAsync } from "expo-clipboard";
import {
  fieldVisitSchema,
  orderListItemSchema,
  paymentReceiptSchema,
  refundReceiptSchema,
  salesmanOrderDetailSchema,
  type SalesmanOrderDetail,
} from "@sales-app/shared";
import { FIREBASE_SETTINGS } from "../../lib/constants";
import { queryClient } from "../../lib/queryClient";
import { orderDetail } from "../../test/order-detail";
import { shopAdmin, store } from "../../test/shop-fixtures";
import { visitDetail, visitOrder, visitTeam } from "../../test/visit-detail";

jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../global.css", () => ({}));
jest.mock("../../lib/constants", () => ({
  ...jest.requireActual("../../lib/constants"),
  API_BASE_URL: "https://api.test",
}));
jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));
jest.mock(
  "expo-file-system",
  () => require("../../test/order-files").orderFiles,
);

const seller = {
  ...shopAdmin,
  role: "salesman",
  username: visitDetail.salesmanName,
  id: visitDetail.salesmanId,
};
const { id, createdAt } = orderDetail;
const path = "/field/orders/" + id;
const endpoint = "/api/orders/" + id;
const shareUrl = "https://shop.test/order#" + "x".repeat(43);
const signingUrl = "https://sign.test/abc";
const mine = salesmanOrderDetailSchema.strip().parse({
  ...orderDetail,
  shopAvailable: true,
  createdByUserId: seller.id,
  shareUrl,
  history: orderDetail.history.map(
    ({ actorUserId, reason, ...event }) => event,
  ),
});
const payment = {
  id: "86394441-a9be-46e0-8bb3-191f92172d66",
  orderId: id,
  recordedByUserId: seller.id,
  paymentDate: createdAt,
  effectiveAmount: "51.00",
  paymentMethod: "upi",
} as const;
const collected = {
  ...mine,
  version: 2,
  paidAmount: payment.effectiveAmount,
  outstandingAmount: "200.00",
  paymentStatus: "partially_paid",
  payments: [payment],
} satisfies SalesmanOrderDetail;
const cancelled = {
  ...collected,
  version: 3,
  createdByUserId: shopAdmin.id,
  cancelledAt: createdAt,
  outstandingAmount: "0.00",
  refundStatus: "due",
  refundDue: collected.paidAmount,
  shareUrl: null,
  history: [],
} satisfies SalesmanOrderDetail;
const refund = {
  id: "6fd4623e-e6da-45a7-b998-a2358f79fb0b",
  orderId: id,
  recordedByUserId: seller.id,
  createdAt,
  refundMethod: "cash",
  amount: "1.00",
} as const;
const originalFetch = globalThis.fetch;
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const button = (name: string) => screen.getByRole("button", { name });
const missing = (name: RegExp) =>
  expect(screen.queryByRole("button", { name })).not.toBeOnTheScreen();
const get = jest.fn();
const list = jest.fn();
const { pagination } = visitTeam;
const row = (order: SalesmanOrderDetail) =>
  orderListItemSchema.strip().parse(order);
const orders = "/field/orders";
const post = jest.fn();
const signing = jest.fn();
let current: SalesmanOrderDetail;

beforeEach(() => {
  Object.assign(FIREBASE_SETTINGS, {
    projectId: "demo-sales-app",
    authHost: "127.0.0.1:19089",
    dbHost: "127.0.0.1:18180",
  });
  current = mine;
  get.mockImplementation(() => reply(current));
  list.mockImplementation(() => reply({ orders: [row(mine)], pagination }));
  signing.mockImplementation(() =>
    reply({ orderId: id, status: "not_requested", updatedAt: null }),
  );
  globalThis.fetch = jest.fn(
    async (url: RequestInfo | URL, init?: RequestInit) => {
      const { pathname, searchParams } = new URL(String(url));
      if (pathname === "/api/users/me") return reply(seller);
      if (pathname === "/api/notifications/unread-count")
        return reply({ unreadCount: 3 });
      if (pathname === "/api/shops")
        return reply({ shops: [store], pagination });
      if (pathname === "/api/shops/" + store.id) return reply(store);
      if (pathname === "/api/visits/sessions")
        return reply({
          sessions: [],
          pagination: { ...pagination, totalCount: 0, totalPages: 0 },
          serverTime: createdAt,
          visitor: null,
        });
      if (pathname === "/api/visits/sessions/" + visitDetail.id)
        return reply({
          visit: fieldVisitSchema
            .strip()
            .parse({ ...visitDetail, orderId: id }),
          shopAvailable: true,
          serverTime: createdAt,
          order: { activeHolds: visitOrder.activeHolds, cancelledAt: null },
        });
      if (init?.method === "POST")
        return post(pathname, JSON.parse(String(init.body)));
      if (pathname === "/api/orders")
        return list(Object.fromEntries(searchParams));
      if (pathname === endpoint) return get();
      if (pathname === endpoint + "/signing") return signing();
      throw new Error("Unexpected endpoint " + pathname);
    },
  );
  jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction });
  jest.mocked(setStringAsync).mockResolvedValue(true);
});

afterEach(() => {
  queryClient.clear();
  onlineManager.setOnline(true);
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
  for (const mock of [get, post, signing, list]) mock.mockReset();
  jest.clearAllMocks();
});

async function open(order: SalesmanOrderDetail) {
  current = order;
  await renderRouter("./app", { initialUrl: path });
  await screen.findByText(order.shopName);
  return userEvent.setup();
}

it.each([orders, path])(
  "blocks Admin links to %s before reading Orders",
  async (route) => {
    jest.mocked(globalThis.fetch).mockResolvedValueOnce(reply(shopAdmin));
    await renderRouter("./app", { initialUrl: route });
    expect(await screen.findByText("Access denied")).toBeVisible();
    expect(get).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  },
);

it("leaves empty history through the available Shops tab", async () => {
  list.mockImplementation(() =>
    reply({
      orders: [],
      pagination: { ...pagination, totalCount: 0, totalPages: 0 },
    }),
  );
  await renderRouter("./app", { initialUrl: orders });
  expect(await screen.findByText("No orders yet")).toBeVisible();
  await userEvent.setup().press(button("Find a shop"));
  expect(await screen.findByLabelText("Shops, tab, 1 of 4")).toBeSelected();
  expect(await screen.findByText(store.name)).toBeVisible();
});

it("opens Orders from a cold receipt, preserves search and pagination on Back, and resets on a new filter", async () => {
  const cursor = "c".repeat(80);
  list.mockImplementation(({ cursor: token }: Record<string, string>) =>
    reply({
      orders: [row(collected)],
      pagination: {
        ...pagination,
        totalPages: 2,
        currentPage: token ? 2 : 1,
        totalCount: 11,
        nextCursor: token ? null : cursor,
      },
    }),
  );
  const user = await open(collected);
  await user.press(button("Back"));
  expect(await screen.findByLabelText("Orders, tab, 3 of 4")).toBeSelected();
  expect(
    await screen.findByRole("button", { name: "Notifications, 3 unread" }),
  ).toBeEnabled();
  await user.press(button("Pending collection"));
  await user.paste(screen.getByLabelText("Search by shop name"), " Shree ");
  const filters = {
    limit: "10",
    status: "pending_collection",
    search: "Shree",
  };
  await waitFor(() =>
    expect(list).toHaveBeenLastCalledWith({ ...filters, page: "1" }),
  );
  await user.press(await screen.findByRole("button", { name: "Next" }));
  expect(await screen.findByText("Page 2 of 2")).toBeVisible();
  expect(list).toHaveBeenLastCalledWith({ ...filters, cursor });
  await user.press(
    screen.getByRole("button", {
      name: /Order #.*Partially paid.*₹200.00 outstanding/,
    }),
  );
  expect(await screen.findByText("Outstanding · ₹200.00")).toBeVisible();
  await user.press(button("Back"));
  expect(await screen.findByText("Page 2 of 2")).toBeVisible();
  expect(screen.getByLabelText("Search by shop name")).toHaveDisplayValue(
    " Shree ",
  );
  await user.press(button("Filter orders"));
  for (const label of [
    "Paid",
    "Unpaid",
    "Partially paid",
    "Partially refunded",
    "Refunded",
  ]) {
    expect(button("Filter " + label)).toBeEnabled();
  }
  list.mockImplementation(() =>
    reply({
      orders: [],
      pagination: { ...pagination, totalCount: 0, totalPages: 0 },
    }),
  );
  await user.press(button("Filter Paid"));
  await user.press(button("Apply filters"));
  expect(await screen.findByText("No matching orders")).toBeVisible();
  expect(list).toHaveBeenLastCalledWith({
    ...filters,
    page: "1",
    status: "paid",
  });
});

it("rejects unrelated results in personal history and exposes team repayments only through refund filters", async () => {
  const user = userEvent.setup();
  list.mockImplementation(() =>
    reply({ orders: [row(cancelled)], pagination }),
  );
  await renderRouter("./app", { initialUrl: orders });
  expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
  expect(screen.queryByText(cancelled.shopName)).not.toBeOnTheScreen();
  current = { ...cancelled, shopAvailable: false };
  await user.press(button("Refund due"));
  expect(await screen.findByText("Team refunds")).toBeVisible();
  expect(list).toHaveBeenLastCalledWith({
    status: "due",
    page: "1",
    limit: "10",
  });
  await user.press(
    await screen.findByRole("button", {
      name: /Cancelled.*Refund due.*₹51.00 to return/,
    }),
  );
  expect(
    await screen.findByRole("button", { name: "Record refund" }),
  ).toBeEnabled();
  missing(
    /share|copy|print|visit|signature|View shop|cancel|correct|dispatch|release/i,
  );
  expect(
    screen.queryByText(
      /Fulfilment history|Holds and cancellation|Visit verification/,
    ),
  ).not.toBeOnTheScreen();
  expect(signing).not.toHaveBeenCalled();

  // A correction to zero can end a colleague’s access before the first refund.
  get.mockResolvedValueOnce(reply({ error: "Missing" }, 404));
  await user.press(button("Refresh"));
  expect(await screen.findByText("This order is unavailable.")).toBeVisible();
  await act(() => onlineManager.setOnline(false));
  await user.press(button("Back"));
  expect(await screen.findByText("Reconnect to load orders.")).toBeVisible();
  expect(screen.queryByText(cancelled.shopName)).not.toBeOnTheScreen();
});

it("keeps saved rows during a failed refresh, then clears all pages on denial", async () => {
  const user = userEvent.setup();
  await renderRouter("./app", { initialUrl: orders });
  expect(await screen.findByText(mine.shopName)).toBeVisible();
  await act(() => onlineManager.setOnline(false));
  expect(button("Refresh orders")).toBeDisabled();
  expect(screen.getByText(/Showing saved orders/)).toBeVisible();
  list.mockRejectedValueOnce(new Error("offline"));
  await act(() => onlineManager.setOnline(true));
  expect(
    await screen.findByText("Couldn’t refresh. Showing saved orders."),
  ).toBeVisible();
  expect(screen.getByText(mine.shopName)).toBeVisible();
  list.mockResolvedValueOnce(reply({ error: "Denied" }, 403));
  await user.press(button("Retry"));
  expect(await screen.findByText("Access denied")).toBeVisible();
  expect(screen.queryByText(mine.shopName)).not.toBeOnTheScreen();
  expect(
    queryClient.getQueriesData({
      queryKey: [seller.tenantId, seller.id, "orders"],
    }),
  ).toEqual([]);
});

it("rejects a private Admin payload and an unrelated active order", async () => {
  get
    .mockResolvedValueOnce(
      reply({ ...orderDetail, createdByUserId: seller.id }),
    )
    .mockResolvedValueOnce(reply({ ...mine, createdByUserId: shopAdmin.id }));
  await renderRouter("./app", { initialUrl: path });
  expect(
    await screen.findByText("Couldn’t load the latest order details."),
  ).toBeVisible();
  expect(screen.queryByText(orderDetail.shopName)).not.toBeOnTheScreen();
  await userEvent.setup().press(button("Retry"));
  expect(
    await screen.findByText("Couldn’t load the latest order details."),
  ).toBeVisible();
  expect(screen.queryByText(orderDetail.shopName)).not.toBeOnTheScreen();
  expect(signing).not.toHaveBeenCalled();
});

it("links to an available shop and the Creator’s own reviewed visit", async () => {
  const user = await open({
    ...mine,
    ...visitOrder,
    visit: {
      startedAt: visitDetail.startedAt,
      reviewStatus: "review_required",
      resolvedAt: null,
      lateCompletedAt: visitOrder.createdAt,
    },
  });
  expect(screen.getByText(/Late completion received/)).toBeVisible();
  await user.press(button("View shop"));
  expect(await screen.findByText("Reference location")).toBeVisible();
  await user.press(button("Back"));
  await user.press(await screen.findByRole("button", { name: "View visit" }));
  expect(
    await screen.findByRole("button", { name: "View order" }),
  ).toBeVisible();
  await user.press(button("Back"));
  expect(await screen.findByText("Visit verification")).toBeVisible();
});

it("keeps a rejected Visit distinct from Order release and Admin fulfilment corrections", async () => {
  const [submitted] = mine.history;
  const held: SalesmanOrderDetail = {
    ...mine,
    ...visitOrder,
    visit: {
      startedAt: visitDetail.startedAt,
      reviewStatus: "admin_rejected",
      resolvedAt: visitOrder.createdAt,
      lateCompletedAt: null,
    },
    cancellationRequest: null,
    activeHolds: ["order_review"],
    version: 2,
    history: [
      {
        ...submitted,
        version: 2,
        eventType: "visit_rejected",
        activeHolds: ["order_review"],
      },
      { ...submitted, activeHolds: ["visit_review"] },
    ],
  };
  const user = await open(held);
  expect(screen.getByText(/Rejected by Admin/)).toBeVisible();
  expect(
    screen.getByText(/on hold for a separate Admin decision/),
  ).toBeVisible();
  expect(screen.getByText("Holds and cancellation")).toBeVisible();
  expect(screen.getByText("Holds at the time · Visit review")).toBeVisible();
  current = {
    ...held,
    activeHolds: [],
    version: 5,
    fulfilmentStage: "preparing",
    history: [
      {
        ...submitted,
        version: 5,
        eventType: "fulfilment_corrected",
        fulfilmentStage: "preparing",
        supersedesVersion: 4,
      },
      {
        ...submitted,
        version: 4,
        eventType: "fulfilment_advanced",
        fulfilmentStage: "ready_for_dispatch",
      },
      { ...submitted, version: 3, eventType: "order_released" },
      ...held.history,
    ],
  };
  await user.press(button("Refresh"));
  expect(
    await screen.findByText("The order was released for fulfilment."),
  ).toBeVisible();
  expect(screen.getByText(/Rejected by Admin/)).toBeVisible();
  expect(screen.getByText("Preparing · Current")).toBeVisible();
  expect(screen.getByText("Fulfilment corrected · Preparing")).toBeVisible();
  expect(
    screen.getByText(/Ready for dispatch · Corrected later/),
  ).toBeVisible();
  missing(/correct|cancel|release|dispatch/i);
  current = {
    ...current,
    version: 6,
    outstandingAmount: "0.00",
    cancelledAt: createdAt,
    refundStatus: "not_required",
    history: [
      {
        ...submitted,
        version: 6,
        eventType: "admin_cancelled",
        fulfilmentStage: "preparing",
      },
      ...current.history,
    ],
  };
  await user.press(button("Refresh"));
  expect(
    await screen.findByText("The linked order was cancelled."),
  ).toBeVisible();
  expect(screen.getByText("Order cancelled by Admin")).toBeVisible();
  expect(screen.getByText(/Rejected by Admin/)).toBeVisible();
  missing(/payment|refund|correct|cancel|release|dispatch/i);
});

it("keeps holds distinct from fulfilment and shares the Creator’s two links only on request", async () => {
  const user = await open({
    ...mine,
    ...visitOrder,
    visit: {
      startedAt: visitDetail.startedAt,
      reviewStatus: "review_required",
      resolvedAt: null,
      lateCompletedAt: null,
    },
  });
  expect(screen.getByText("Visit review hold")).toBeVisible();
  expect(screen.getByText("Cancellation request hold")).toBeVisible();
  expect(screen.getByText("Not started · Current")).toBeVisible();
  expect(screen.getByText(/Contact your Admin/)).toBeVisible();
  expect(screen.getByText("Order total · ₹251.00")).toBeVisible();
  missing(/cancel|correct|preparing|approve|reject|dispatch|release|edit/i);
  expect(Share.share).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
  await user.press(button("Share status link"));
  await user.press(button("Copy status link"));
  await user.press(button("Copy status link"));
  expect(Share.share).toHaveBeenCalledWith({ message: shareUrl });
  expect(setStringAsync).toHaveBeenCalledTimes(2);
  expect(setStringAsync).toHaveBeenCalledWith(shareUrl);
  await user.press(button("Request signature"));
  await user.type(
    screen.getByLabelText("Recipient email"),
    "shop@example.test",
  );
  post.mockResolvedValueOnce(reply({ orderId: id, signingUrl }));
  await user.press(button("Create signing link"));
  expect(post).toHaveBeenCalledWith(endpoint + "/signing", {
    recipientEmail: "shop@example.test",
    submissionId: expect.any(String),
  });
  await user.press(
    await screen.findByRole("button", { name: "Copy signing link" }),
  );
  expect(setStringAsync).toHaveBeenLastCalledWith(signingUrl);
  expect(Share.share).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Visit review hold")).toBeVisible();
});

function collect(order: SalesmanOrderDetail) {
  post.mockImplementationOnce((_, { submissionId }) => {
    current = order;
    const { effectiveAmount, ...entry } = order.payments[0];
    return reply(
      paymentReceiptSchema.strip().parse({
        ...order,
        submissionId,
        payment: {
          ...entry,
          amountPaid: effectiveAmount,
          reference: null,
          notes: null,
        },
      }),
    );
  });
}

it("uses the reviewed amount for partial and full payment and reports only acknowledged totals", async () => {
  const user = await open(mine);
  await user.press(button("Record payment"));
  const amount = screen.getByLabelText("Amount (INR)");
  expect(amount).toHaveDisplayValue("251.00");
  await user.clear(amount);
  await user.type(amount, "51");
  await user.press(screen.getByRole("radio", { name: "UPI" }));
  collect(collected);
  await user.press(button("Save payment"));
  expect(await screen.findByText("Partially paid")).toBeVisible();
  expect(screen.getByText("Outstanding · ₹200.00")).toBeVisible();
  missing(/correct|cancel/i);
  expect(post).toHaveBeenCalledWith(endpoint + "/payments", {
    amountPaid: "51.00",
    paymentMethod: "upi",
    submissionId: expect.any(String),
  });
  await user.press(button("Record payment"));
  await user.clear(screen.getByLabelText("Amount (INR)"));
  await user.press(button("Paid in full"));
  expect(screen.getByLabelText("Amount (INR)")).toHaveDisplayValue("200.00");
  await user.press(screen.getByRole("radio", { name: "Cash" }));
  collect({
    ...collected,
    payments: [
      {
        ...payment,
        id: refund.id,
        paymentMethod: "cash",
        effectiveAmount: "200.00",
      },
      payment,
    ],
    paymentStatus: "paid",
    version: 3,
    paidAmount: "251.00",
    outstandingAmount: "0.00",
  });
  await user.press(button("Save payment"));
  expect(await screen.findByText("Paid")).toBeVisible();
  expect(screen.getByText("Collected · ₹251.00")).toBeVisible();
  expect(post).toHaveBeenLastCalledWith(endpoint + "/payments", {
    amountPaid: "200.00",
    paymentMethod: "cash",
    submissionId: expect.any(String),
  });
  missing(/payment|refund/i);
});

it("records a partial refund for another Creator and closes a stale full refund after a conflict", async () => {
  const user = await open(cancelled);
  missing(/share|copy|signature|print|payment|replacement|cancel/i);
  expect(screen.getByText("₹51.00 · UPI")).toBeVisible();
  await user.press(button("Record refund"));
  const amount = screen.getByLabelText("Amount (INR)");
  expect(amount).toHaveDisplayValue("51.00");
  await user.press(screen.getByRole("radio", { name: "Cash" }));
  await user.clear(amount);
  await user.type(amount, "51.01");
  expect(button("Save refund")).toBeDisabled();
  await user.clear(amount);
  await user.type(amount, "1");
  post.mockImplementationOnce((_, { submissionId }) => {
    current = {
      ...cancelled,
      refundDue: "50.00",
      refundedAmount: "1.00",
      version: 4,
      refunds: [refund],
      refundStatus: "partially_refunded",
    };
    return reply(
      refundReceiptSchema.strip().parse({
        ...current,
        submissionId,
        refund: { ...refund, notes: null, reference: null },
      }),
    );
  });
  await user.press(button("Save refund"));
  expect(await screen.findByText("Due back · ₹50.00")).toBeVisible();
  expect(post).toHaveBeenCalledWith(endpoint + "/refunds", {
    expectedVersion: 3,
    amount: "1.00",
    refundMethod: "cash",
    submissionId: expect.any(String),
  });
  await user.press(button("Record refund"));
  await user.press(button("Refund in full"));
  await user.press(screen.getByRole("radio", { name: "UPI" }));
  current = {
    ...current,
    version: 5,
    refundDue: "0.00",
    refundedAmount: "51.00",
    refundStatus: "refunded",
    refunds: [
      {
        ...refund,
        id: payment.id,
        amount: "50.00",
        recordedByUserId: shopAdmin.id,
      },
      refund,
    ],
  };
  post.mockResolvedValueOnce(reply({ error: "Order changed" }, 409));
  await user.press(button("Save refund"));
  expect(await screen.findByText(/The order changed/)).toBeVisible();
  expect(await screen.findByText("Refunded · ₹51.00")).toBeVisible();
  missing(/share|copy|signature|print|payment|refund|cancel/i);
  expect(post).toHaveBeenLastCalledWith(endpoint + "/refunds", {
    expectedVersion: 4,
    amount: "50.00",
    refundMethod: "upi",
    submissionId: expect.any(String),
  });
  expect(post).toHaveBeenCalledTimes(2);
  expect(signing).not.toHaveBeenCalled();
});

it("keeps production status links gated and removes saved details on a denied refresh", async () => {
  FIREBASE_SETTINGS.projectId = "sales-cloud";
  await open(mine);
  missing(/status link/);
  expect(button("Preview and print")).toBeEnabled();
  await act(() => onlineManager.setOnline(false));
  expect(button("Record payment")).toBeDisabled();
  get.mockResolvedValueOnce(reply({ error: "Missing" }, 404));
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByText("This order is unavailable.")).toBeVisible();
  expect(screen.queryByText(mine.shopName)).not.toBeOnTheScreen();
  expect(
    queryClient.getQueryData([seller.tenantId, seller.id, "orders", id]),
  ).toBeUndefined();
  expect(post).not.toHaveBeenCalled();
});
