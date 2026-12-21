import "react-native-reanimated";
import { act, screen, userEvent } from "@testing-library/react-native";
import { onlineManager } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import { Share } from "react-native";
import { setStringAsync } from "expo-clipboard";
import {
  paymentReceiptSchema,
  refundReceiptSchema,
  salesmanOrderDetailSchema,
  type SalesmanOrderDetail,
} from "@sales-app/shared";
import { FIREBASE_SETTINGS } from "../../lib/constants";
import { queryClient } from "../../lib/queryClient";
import { orderDetail } from "../../test/order-detail";
import { shopAdmin } from "../../test/shop-fixtures";
import { visitDetail, visitOrder } from "../../test/visit-detail";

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
  signing.mockImplementation(() =>
    reply({ orderId: id, status: "not_requested", updatedAt: null }),
  );
  globalThis.fetch = jest.fn(
    async (url: RequestInfo | URL, init?: RequestInit) => {
      const { pathname } = new URL(String(url));
      if (pathname === "/api/users/me") return reply(seller);
      if (init?.method === "POST")
        return post(pathname, JSON.parse(String(init.body)));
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
  for (const mock of [get, post, signing]) mock.mockReset();
  jest.clearAllMocks();
});

async function open(order: SalesmanOrderDetail) {
  current = order;
  await renderRouter("./app", { initialUrl: path });
  await screen.findByText(order.shopName);
  return userEvent.setup();
}

it("blocks Admin deep links to the field receipt before reading the order", async () => {
  jest.mocked(globalThis.fetch).mockResolvedValueOnce(reply(shopAdmin));
  await renderRouter("./app", { initialUrl: path });
  expect(await screen.findByText("Access denied")).toBeVisible();
  expect(get).not.toHaveBeenCalled();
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

it("keeps holds distinct from fulfilment and shares the Creator’s two links only on request", async () => {
  const user = await open({ ...mine, ...visitOrder });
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
