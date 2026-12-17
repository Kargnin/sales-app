import {
  act,
  render,
  screen,
  userEvent,
  waitFor,
} from "@testing-library/react-native";
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import {
  orderTransitionReceiptSchema,
  type AdminOrderDetail,
  type OrderHistoryEntry,
} from "@sales-app/shared";
import OrderDetailScreen from "../../../app/(admin)/orders/[id]";
import { queryClient } from "../../lib/queryClient";
import { useAuthStore } from "../../stores/authStore";
import { orderDetail } from "../../test/order-detail";
import { shopAdmin } from "../../test/shop-fixtures";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), canGoBack: () => false, replace: jest.fn() },
  useLocalSearchParams: jest.fn(),
  useIsFocused: () => true,
}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));

const endpoint = "/api/orders/" + orderDetail.id;
const detailKey = [shopAdmin.tenantId, shopAdmin.id, "orders", orderDetail.id];
const originalFetch = globalThis.fetch;
const get = jest.fn();
const post = jest.fn();
let current: AdminOrderDetail;
const button = (name: string) => screen.getByRole("button", { name });
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const submitted = orderDetail.history[0];

// Keep the shared cache cleanup without leaving five-minute timers in Jest.
const defaults = queryClient.getDefaultOptions();
queryClient.setDefaultOptions({
  queries: { ...defaults.queries, gcTime: Infinity },
  mutations: { ...defaults.mutations, gcTime: Infinity },
});

beforeEach(() => {
  current = orderDetail;
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: orderDetail.id });
  useAuthStore.setState({ status: "signedIn", user: shopAdmin });
  get.mockImplementation(() => response(current));
  globalThis.fetch = jest.fn(
    async (url: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      if (init?.method === "POST")
        return post(path, JSON.parse(String(init.body)));
      if (path === endpoint) return get();
      throw new Error("Unexpected read");
    },
  );
});

afterEach(() => {
  queryClient.clear();
  onlineManager.setOnline(true);
  get.mockReset();
  post.mockReset();
  globalThis.fetch = originalFetch;
  jest.clearAllMocks();
});

async function openOrder(fields: Partial<AdminOrderDetail> = {}) {
  current = { ...current, ...fields };
  const user = userEvent.setup();
  await render(
    <QueryClientProvider client={queryClient}>
      <OrderDetailScreen />
    </QueryClientProvider>,
  );
  await screen.findByText(current.shopName);
  return user;
}

function acknowledge(fields: Partial<AdminOrderDetail>) {
  post.mockImplementationOnce((_, { submissionId }) => {
    current = { ...current, ...fields, version: current.version + 1 };
    return response(
      orderTransitionReceiptSchema.strip().parse({ ...current, submissionId }),
    );
  });
}

it("shows fixed INR lines and provenance, then advances only through the permitted stages", async () => {
  const user = await openOrder();
  expect(screen.getByText(/Created by Owner \(Admin\)/)).toBeVisible();
  expect(screen.getByText(/Submitted .*Phone/)).toBeVisible();
  expect(screen.getByText("Sandalwood soap")).toBeVisible();
  expect(screen.getByText("2 × ₹125.50")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /Edit|Share|Payment|Sign/i }),
  ).not.toBeOnTheScreen();

  const stages = [
    [
      "Start preparing",
      "Confirm preparation",
      "start-preparing",
      "preparing",
      "Mark ready for dispatch",
      ["cancel", "ready-for-dispatch", "correct-fulfilment"],
    ],
    [
      "Mark ready for dispatch",
      "Confirm ready",
      "ready-for-dispatch",
      "ready_for_dispatch",
      "Mark dispatched",
      ["cancel", "dispatch", "correct-fulfilment"],
    ],
    [
      "Mark dispatched",
      "Confirm dispatch",
      "dispatch",
      "dispatched",
      "Mark delivered",
      ["deliver", "correct-fulfilment"],
    ],
    [
      "Mark delivered",
      "Confirm delivery",
      "deliver",
      "delivered",
      "Delivery recorded.",
      ["correct-fulfilment"],
    ],
  ] as const;
  for (const [
    label,
    confirm,
    action,
    fulfilmentStage,
    result,
    allowedActions,
  ] of stages) {
    const expectedVersion = current.version;
    acknowledge({ fulfilmentStage, allowedActions: [...allowedActions] });
    expect(screen.queryByText(result)).not.toBeOnTheScreen();
    await user.press(button(label));
    if (action === "dispatch")
      expect(screen.getByText(/physically left the warehouse/)).toBeVisible();
    if (action === "deliver")
      expect(screen.queryByText("Cancel order")).not.toBeOnTheScreen();
    await user.press(button(confirm));
    expect(await screen.findByText(result)).toBeVisible();
    expect(post).toHaveBeenLastCalledWith(`${endpoint}/${action}`, {
      expectedVersion,
      submissionId: expect.any(String),
    });
  }
  expect(screen.queryByText("Cancel order")).not.toBeOnTheScreen();
  expect(screen.queryByText("Mark delivered")).not.toBeOnTheScreen();
});

it("corrects a factual mistake only after confirming a specific target, preserving the original event", async () => {
  const dispatch: OrderHistoryEntry = {
    ...submitted,
    version: 4,
    fulfilmentStage: "dispatched",
    eventType: "fulfilment_advanced",
  };
  const user = await openOrder({
    fulfilmentStage: "dispatched",
    version: 4,
    history: [dispatch, submitted],
    allowedActions: ["deliver", "correct-fulfilment"],
  });
  await user.press(button("Correct fulfilment"));
  expect(screen.getByText(/won’t reverse payments/)).toBeVisible();
  expect(
    screen.queryByRole("radio", { name: "Dispatched" }),
  ).not.toBeOnTheScreen();
  await user.press(screen.getByRole("radio", { name: "Preparing" }));
  await user.press(screen.getByRole("checkbox"));
  expect(button("Confirm correction")).toBeDisabled();
  await user.type(screen.getByLabelText("Reason"), "Still here");
  expect(button("Confirm correction")).toBeEnabled();
  await user.press(screen.getByRole("radio", { name: "Ready for dispatch" }));
  expect(button("Confirm correction")).toBeDisabled();
  await user.press(screen.getByRole("checkbox"));
  acknowledge({
    fulfilmentStage: "ready_for_dispatch",
    allowedActions: ["dispatch", "cancel", "correct-fulfilment"],
    history: [
      {
        ...dispatch,
        eventType: "fulfilment_corrected",
        version: 5,
        reason: "Still here",
        supersedesVersion: 4,
        fulfilmentStage: "ready_for_dispatch",
      },
      dispatch,
      submitted,
    ],
  });
  await user.press(button("Confirm correction"));
  expect(
    await screen.findByText("Corrects the stage recorded in v4"),
  ).toBeVisible();
  expect(screen.getByText("Fulfilment advanced · Dispatched")).toBeVisible();
  expect(post).toHaveBeenCalledWith(endpoint + "/correct-fulfilment", {
    submissionId: expect.any(String),
    expectedVersion: 4,
    expectedStage: "dispatched",
    targetStage: "ready_for_dispatch",
    confirmed: true,
    reason: "Still here",
  });
});

const partial: Partial<AdminOrderDetail> = {
  paidAmount: "100.00",
  outstandingAmount: "151.00",
  paymentStatus: "partially_paid",
  version: 3,
  payments: [
    {
      id: "225a16b0-5aa6-4739-b77c-71f2320ba450",
      orderId: orderDetail.id,
      recordedByUserId: shopAdmin.id,
      paymentMethod: "upi",
      paymentDate: orderDetail.createdAt,
      amountPaid: "110.00",
      effectiveAmount: "100.00",
      notes: "Deposit",
      reference: "PAY-10",
    },
  ],
  corrections: [
    {
      id: "1b97346f-eb66-460d-a15d-7de287264e1b",
      orderId: orderDetail.id,
      paymentId: "225a16b0-5aa6-4739-b77c-71f2320ba450",
      correctedByUserId: shopAdmin.id,
      effectiveAmount: "100.00",
      createdAt: orderDetail.createdAt,
      reason: "Typo",
      version: 3,
    },
  ],
};

it("allows cancellation beyond the retailer window, retains payment history and links to a separate new order", async () => {
  const user = await openOrder(partial);
  await user.press(button("Cancel order"));
  expect(
    screen.getByText(/Return ₹100.00 to the retailer separately/),
  ).toBeVisible();
  expect(button("Confirm cancellation")).toBeDisabled();
  await user.type(screen.getByLabelText("Reason"), " Wrong quantity ");
  acknowledge({
    cancelledAt: orderDetail.createdAt,
    outstandingAmount: "0.00",
    refundDue: "100.00",
    refundStatus: "due",
    allowedActions: [],
    history: [
      {
        ...submitted,
        eventType: "admin_cancelled",
        reason: "Wrong quantity",
        version: 4,
      },
      submitted,
    ],
  });
  await user.press(button("Confirm cancellation"));
  expect(await screen.findByText("Due back · ₹100.00")).toBeVisible();
  expect(post).toHaveBeenCalledWith(endpoint + "/cancel", {
    expectedVersion: 3,
    submissionId: expect.any(String),
    reason: "Wrong quantity",
  });
  expect(screen.getByText("Wrong quantity")).toBeVisible();
  expect(screen.getByText("Outstanding · ₹0.00")).toBeVisible();
  expect(screen.getByText("₹110.00 · UPI")).toBeVisible();
  expect(screen.getByText("Corrected to ₹100.00")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Cancel order" }),
  ).not.toBeOnTheScreen();
  await user.press(button("Start a new order"));
  expect(router.push).toHaveBeenCalledWith({
    pathname: "/(admin)/orders/new",
    params: { shopId: orderDetail.shopId },
  });
});

it("separates partial refunds from payments and keeps both timelines read-only", async () => {
  await openOrder({
    ...partial,
    allowedActions: [],
    cancelledAt: orderDetail.createdAt,
    refundStatus: "partially_refunded",
    refundedAmount: "70.00",
    refundDue: "30.00",
    outstandingAmount: "0.00",
    refunds: [
      {
        id: "b5faeb45-4ecd-4e62-bda4-eb40c009b286",
        orderId: orderDetail.id,
        recordedByUserId: shopAdmin.id,
        createdAt: orderDetail.createdAt,
        amount: "70.00",
        refundMethod: "cash",
        reference: null,
        notes: "Returned in person",
      },
    ],
  });
  expect(screen.getByText("₹70.00 · Cash")).toBeVisible();
  expect(screen.getByText("Returned in person")).toBeVisible();
  expect(screen.getByText("Partially paid")).toBeVisible();
  expect(screen.getByText("Due back · ₹30.00")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /Payment|Refund/i }),
  ).not.toBeOnTheScreen();
});

it.each([
  ["Approve cancellation", "Approve and cancel order", "approve-cancellation"],
  ["Reject cancellation", "Confirm rejection", "reject-cancellation"],
])(
  "requires a reason for %s and shows the original request stage",
  async (label, confirm, action) => {
    const user = await openOrder({
      version: 3,
      activeHolds: ["cancellation"],
      cancellationRequest: "pending",
      fulfilmentStage: "preparing",
      allowedActions: ["cancel", "approve-cancellation", "reject-cancellation"],
      history: [
        {
          ...submitted,
          eventType: "cancellation_requested",
          actorUserId: null,
          activeHolds: ["cancellation"],
          fulfilmentStage: "preparing",
          version: 3,
        },
        submitted,
      ],
    });
    expect(
      screen.getByText(/Retailer requested cancellation .*Preparing/),
    ).toBeVisible();
    expect(screen.queryByText("Mark ready for dispatch")).not.toBeOnTheScreen();
    expect(screen.queryByText("Correct fulfilment")).not.toBeOnTheScreen();
    await user.press(button(label));
    expect(button(confirm)).toBeDisabled();
    await user.type(screen.getByLabelText("Reason"), "Checked by phone");
    const approved = action === "approve-cancellation";
    acknowledge({
      activeHolds: [],
      cancellationRequest: approved ? "approved" : "rejected",
      allowedActions: approved
        ? []
        : ["cancel", "ready-for-dispatch", "correct-fulfilment"],
      ...(approved && {
        cancelledAt: orderDetail.createdAt,
        refundStatus: "not_required",
        outstandingAmount: "0.00",
      }),
    });
    await user.press(button(confirm));
    expect(
      await screen.findByText(
        approved ? "Order history" : "Mark ready for dispatch",
      ),
    ).toBeVisible();
    expect(post).toHaveBeenCalledWith(endpoint + "/" + action, {
      expectedVersion: 3,
      submissionId: expect.any(String),
      reason: "Checked by phone",
    });
  },
);

it("separates visit review from subsequent order release and shows rejection evidence", async () => {
  const visit = {
    startedAt: orderDetail.createdAt,
    reviewStatus: "review_required",
    hadLivePhoto: true,
    missingPhotoReason: null,
    failureReasons: ["outside_radius"],
  } satisfies AdminOrderDetail["visit"];
  const user = await openOrder({
    activeHolds: ["visit_review"],
    allowedActions: ["cancel"],
    visit,
    visitId: "4c0a645e-a10f-4aab-81bc-d350235ce063",
    intakeMethod: "in_person",
    creatorRole: "salesman",
    creatorName: "Ravi",
    createdByUserId: "c602a18a-8617-4bf8-a4d6-54c70ddaaedc",
  });
  expect(screen.getByText("Visit review hold")).toBeVisible();
  expect(screen.getByText("Created by Ravi (Salesman)")).toBeVisible();
  expect(screen.queryByText("Release for fulfilment")).not.toBeOnTheScreen();
  current = {
    ...current,
    activeHolds: ["order_review"],
    allowedActions: ["cancel", "release-for-fulfilment"],
    visit: { ...visit, reviewStatus: "admin_rejected" },
    version: 2,
    history: [
      {
        ...submitted,
        activeHolds: ["order_review"],
        version: 2,
        eventType: "visit_rejected",
        reason: "Photo from another shop",
      },
      submitted,
    ],
  };
  await user.press(button("Refresh"));
  expect(await screen.findByText("Order review hold")).toBeVisible();
  expect(screen.getByText("Outside shop radius")).toBeVisible();
  expect(screen.getByText(/Rejected .*Photo from another shop/)).toBeVisible();
  await user.press(button("Release for fulfilment"));
  expect(button("Confirm release")).toBeDisabled();
  await user.type(screen.getByLabelText("Reason"), "Retailer called");
  acknowledge({ activeHolds: [], allowedActions: orderDetail.allowedActions });
  await user.press(button("Confirm release"));
  expect(await screen.findByText("Start preparing")).toBeVisible();
  expect(post).toHaveBeenCalledWith(endpoint + "/release-for-fulfilment", {
    expectedVersion: 2,
    submissionId: expect.any(String),
    reason: "Retailer called",
  });
  expect(screen.getByText(/Rejected by Admin/)).toBeVisible();
});

it("preserves an unacknowledged reason and reuses the same command only on explicit retry", async () => {
  const user = await openOrder();
  await user.press(button("Cancel order"));
  await user.type(screen.getByLabelText("Reason"), "Wrong address");
  post.mockRejectedValueOnce(new Error("Connection dropped"));
  await user.press(button("Confirm cancellation"));
  expect(await screen.findByText(/Couldn’t confirm the result/)).toBeVisible();
  expect(screen.getByLabelText("Reason")).toHaveDisplayValue("Wrong address");
  await act(() => onlineManager.setOnline(false));
  expect(button("Confirm cancellation")).toBeDisabled();
  await act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(button("Confirm cancellation")).toBeEnabled());
  expect(post).toHaveBeenCalledTimes(1);
  acknowledge({
    cancelledAt: orderDetail.createdAt,
    refundStatus: "not_required",
    outstandingAmount: "0.00",
    allowedActions: [],
  });
  await user.press(button("Confirm cancellation"));
  expect(await screen.findByText("Order cancelled.")).toBeVisible();
  expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
});

it("dismisses stale decisions on conflict, hides stale permissions through refresh failure and lets the Admin retry", async () => {
  const user = await openOrder();
  await user.press(button("Start preparing"));
  post.mockResolvedValueOnce(response({ error: "Order changed" }, 409));
  get.mockRejectedValueOnce(new Error("Disconnected"));
  await user.press(button("Confirm preparation"));
  expect(await screen.findByText(/The order changed/)).toBeVisible();
  expect(screen.queryByText("Start preparing")).not.toBeOnTheScreen();
  current = {
    ...current,
    version: 2,
    fulfilmentStage: "preparing",
    allowedActions: ["cancel", "ready-for-dispatch", "correct-fulfilment"],
  };
  await user.press(await screen.findByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Mark ready for dispatch")).toBeVisible();
  expect(post).toHaveBeenCalledTimes(1);
});

it("removes stale private details on denial and returns a direct link to orders", async () => {
  const user = await openOrder();
  get.mockResolvedValueOnce(response({ error: "Missing" }, 404));
  await user.press(button("Refresh"));
  expect(await screen.findByText("This order is unavailable.")).toBeVisible();
  expect(screen.queryByText(orderDetail.shopName)).not.toBeOnTheScreen();
  expect(queryClient.getQueryData(detailKey)).toBeUndefined();
  await user.press(button("Back"));
  expect(router.replace).toHaveBeenCalledWith("/(admin)/orders");
});
