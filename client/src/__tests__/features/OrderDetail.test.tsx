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
  paymentReceiptSchema,
  paymentCorrectionReceiptSchema,
  refundReceiptSchema,
  paymentSchema,
  refundSchema,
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
      if (path === endpoint + "/signing")
        return response({
          orderId: current.id,
          status: "not_requested",
          updatedAt: null,
        });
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
  await screen.findByRole("button", { name: "Request signature" });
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
    screen.queryByRole("button", { name: /Edit|Refund|Correct payment/i }),
  ).not.toBeOnTheScreen();
  expect(button("Record payment")).toBeEnabled();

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
}, 15_000);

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

const partial = {
  canCorrectPayments: true,
  paidAmount: "100.00",
  outstandingAmount: "151.00",
  paymentStatus: "partially_paid",
  version: 3,
  payments: [
    {
      id: "225a16b0-5aa6-4739-b77c-71f2320ba450",
      orderId: orderDetail.id,
      recordedByUserId: shopAdmin.id,
      recordedByName: shopAdmin.username,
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
} satisfies Partial<AdminOrderDetail>;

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

it("separates partial refunds from payments and locks corrections after the first refund", async () => {
  await openOrder({
    ...partial,
    canCorrectPayments: false,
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
        recordedByName: shopAdmin.username,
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
    screen.queryByRole("button", { name: /Payment|Correct refund/i }),
  ).not.toBeOnTheScreen();
  expect(button("Record refund")).toBeEnabled();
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

it("rechecks a lost payment in the form before retrying the original submission", async () => {
  const user = await openOrder();
  await user.press(button("Record payment"));
  await user.press(screen.getByRole("radio", { name: "UPI" }));
  await replaceAmount(user, "100");
  await user.type(screen.getByLabelText("Reference (optional)"), "R1");
  post.mockRejectedValueOnce(new Error("Response lost"));
  get.mockRejectedValueOnce(new Error("Offline"));
  await user.press(button("Save payment"));

  expect(
    await screen.findByText(
      /Couldn’t confirm the result.*without submitting again/,
    ),
  ).toBeVisible();
  expect(
    screen.queryByText(/Couldn’t refresh the order/),
  ).not.toBeOnTheScreen();
  expect(button("Save payment")).toBeDisabled();
  expect(screen.getByRole("radio", { name: "Cash" })).toBeDisabled();
  let resolve!: (response: Response) => void;
  get.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  await user.press(button("Refresh order"));
  expect(button("Refresh order")).toBeBusy();
  expect(button("Save payment")).toBeDisabled();
  await act(() => resolve(response(current)));
  await waitFor(() => expect(button("Save payment")).toBeEnabled());
  expect(screen.getByLabelText("Amount (INR)")).toHaveDisplayValue("100");
  expect(screen.getByLabelText("Reference (optional)")).toHaveDisplayValue(
    "R1",
  );
  expect(post).toHaveBeenCalledTimes(1);

  record(partial);
  await user.press(button("Save payment"));
  expect(await screen.findByText(/Payment recorded/)).toBeVisible();
  await screen.findByRole("button", { name: "Request signature" });
  expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
});

it("calls out an unconfirmed payment when a fresh balance arrives after a lost response", async () => {
  const user = await openOrder();
  await user.press(button("Record payment"));
  await user.press(screen.getByRole("radio", { name: "UPI" }));
  await replaceAmount(user, "100");
  current = { ...current, ...partial };
  post.mockRejectedValueOnce(new Error("Response lost"));
  await user.press(button("Save payment"));
  expect(
    await screen.findByText(/Check the order history and balance/),
  ).toBeVisible();
  await screen.findByRole("button", { name: "Request signature" });
  expect(screen.getByText("Collected · ₹100.00")).toBeVisible();
  expect(screen.queryByText("Save payment")).not.toBeOnTheScreen();
  expect(screen.queryByText(/Payment recorded/)).not.toBeOnTheScreen();
  expect(post).toHaveBeenCalledTimes(1);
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

it("stops loading and offers a read-only retry when a conflict refresh returns the old version", async () => {
  const user = await openOrder();
  await user.press(button("Start preparing"));
  post.mockResolvedValueOnce(response({ error: "Order changed" }, 409));
  await user.press(button("Confirm preparation"));
  expect(
    await screen.findByText(/Couldn’t load the latest order/),
  ).toBeVisible();
  expect(
    screen.queryByLabelText("Loading order details"),
  ).not.toBeOnTheScreen();
  expect(screen.queryByText("Start preparing")).not.toBeOnTheScreen();
  current = { ...current, version: 2 };
  await user.press(button("Retry"));
  expect(await screen.findByText("Start preparing")).toBeVisible();
  await screen.findByRole("button", { name: "Request signature" });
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

const cancelled = {
  ...partial,
  cancelledAt: orderDetail.createdAt,
  refundStatus: "due",
  refundDue: partial.paidAmount,
  outstandingAmount: "0.00",
  allowedActions: [],
  version: 4,
} satisfies Partial<AdminOrderDetail>;

const returned = {
  id: "84e4ed7e-7471-41ea-a9c4-a61bbfe0ac4b",
  orderId: orderDetail.id,
  recordedByUserId: shopAdmin.id,
  recordedByName: shopAdmin.username,
  amount: "0.01",
  createdAt: orderDetail.createdAt,
  refundMethod: "cash",
  reference: "REF1",
  notes: "In person",
} satisfies AdminOrderDetail["refunds"][number];

function record(fields: Partial<AdminOrderDetail>) {
  post.mockImplementationOnce((url: string, { submissionId }) => {
    current = { ...current, ...fields, version: current.version + 1 };
    const balance = { ...current, submissionId };
    if (url.endsWith("/payments"))
      return response(
        paymentReceiptSchema.strip().parse({
          ...balance,
          payment: paymentSchema.strip().parse(current.payments[0]),
        }),
        201,
      );
    if (url.endsWith("/refunds"))
      return response(
        refundReceiptSchema.strip().parse({
          ...balance,
          refund: refundSchema.strip().parse(current.refunds[0]),
        }),
        201,
      );
    return response(
      paymentCorrectionReceiptSchema.strip().parse({
        ...balance,
        correction: current.corrections.at(-1),
      }),
      201,
    );
  });
}

async function replaceAmount(
  user: ReturnType<typeof userEvent.setup>,
  value: string,
) {
  const field = screen.getByLabelText(/amount \(INR\)/i);
  await user.clear(field);
  await user.type(field, value);
}

it("records paise, requires a method and uses the exact remaining balance for Paid in full", async () => {
  const user = await openOrder();
  await user.press(button("Record payment"));
  expect(screen.getByLabelText("Amount (INR)")).toHaveDisplayValue("251.00");
  expect(button("Save payment")).toBeDisabled();
  await user.press(screen.getByRole("radio", { name: "UPI" }));
  for (const amount of ["251.01", "0", "1.001"]) {
    await replaceAmount(user, amount);
    expect(button("Save payment")).toBeDisabled();
  }
  await replaceAmount(user, "0.01");
  await user.type(screen.getByLabelText("Reference (optional)"), " R1 ");
  await user.type(screen.getByLabelText("Notes (optional)"), "First");
  const payment = {
    ...partial.payments[0],
    amountPaid: "0.01",
    effectiveAmount: "0.01",
    reference: "R1",
    notes: "First",
  };
  record({
    paidAmount: "0.01",
    outstandingAmount: "250.99",
    paymentStatus: "partially_paid",
    canCorrectPayments: true,
    payments: [payment],
  });
  await user.press(button("Save payment"));
  expect(await screen.findByText("Partially paid")).toBeVisible();
  expect(screen.getByText("Outstanding · ₹250.99")).toBeVisible();
  expect(screen.getByText("Ref. R1")).toBeVisible();
  expect(screen.getByText("First")).toBeVisible();
  expect(post).toHaveBeenCalledWith(endpoint + "/payments", {
    amountPaid: "0.01",
    paymentMethod: "upi",
    reference: "R1",
    notes: "First",
    submissionId: expect.any(String),
  });
  await user.press(button("Record payment"));
  expect(screen.getByLabelText("Amount (INR)")).toHaveDisplayValue("250.99");
  await replaceAmount(user, "1");
  await user.press(button("Paid in full"));
  await user.press(screen.getByRole("radio", { name: "Bank transfer" }));
  record({
    paidAmount: "251.00",
    outstandingAmount: "0.00",
    paymentStatus: "paid",
    payments: [
      {
        ...payment,
        id: "26e826b6-b410-490c-ba04-5c54926e085d",
        paymentMethod: "bank_transfer",
        amountPaid: "250.99",
        effectiveAmount: "250.99",
        notes: null,
        reference: null,
      },
      payment,
    ],
  });
  await user.press(button("Save payment"));
  expect(await screen.findByText("Paid")).toBeVisible();
  expect(screen.getByText("Collected · ₹251.00")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Record payment" }),
  ).not.toBeOnTheScreen();
  expect(post).toHaveBeenLastCalledWith(endpoint + "/payments", {
    amountPaid: "250.99",
    paymentMethod: "bank_transfer",
    submissionId: expect.any(String),
  });
  expect(post).toHaveBeenCalledTimes(2);
});

it("corrects the chosen effective payment to zero with a reason, retaining both previous entries", async () => {
  const other = {
    ...partial.payments[0],
    id: "cedcdbaf-067d-4b8c-ac5c-eaf58d18fd90",
    amountPaid: "50.01",
    effectiveAmount: "50.01",
    recordedByName: "Uma",
    recordedByUserId: "bca1c2e0-3586-43b2-8bc8-134680776db1",
    notes: null,
    reference: null,
  };
  const user = await openOrder({
    ...cancelled,
    paidAmount: "150.01",
    refundDue: "150.01",
    payments: [other, ...partial.payments],
  });
  expect(screen.getByText(/· Uma/)).toBeVisible();
  await user.press(
    screen.getByRole("button", { name: /^Correct payment of ₹110/ }),
  );
  expect(
    screen.getByText("Original ₹110.00 · Effective ₹100.00"),
  ).toBeVisible();
  expect(screen.getByText("Maximum · ₹200.99")).toBeVisible();
  await replaceAmount(user, "0");
  expect(button("Save correction")).toBeDisabled();
  await user.type(screen.getByLabelText("Reason"), "Duplicate");
  await replaceAmount(user, "201");
  expect(button("Save correction")).toBeDisabled();
  await replaceAmount(user, "0");
  const correction = {
    ...partial.corrections[0],
    id: "2c93cd86-6654-4206-9bbd-6c1075db246f",
    effectiveAmount: "0.00",
    reason: "Duplicate",
    version: 5,
  };
  record({
    paidAmount: "50.01",
    refundDue: "50.01",
    payments: [other, { ...partial.payments[0], effectiveAmount: "0.00" }],
    corrections: [...partial.corrections, correction],
  });
  await user.press(button("Save correction"));
  expect(await screen.findByText("Due back · ₹50.01")).toBeVisible();
  expect(screen.getByText("Collected · ₹50.01")).toBeVisible();
  expect(screen.getByText("₹110.00 · UPI")).toBeVisible();
  expect(screen.getByText("Effective · ₹0.00")).toBeVisible();
  expect(screen.getByText("Typo")).toBeVisible();
  expect(screen.getByText("Duplicate")).toBeVisible();
  expect(post).toHaveBeenCalledWith(
    endpoint + "/payments/" + correction.paymentId + "/corrections",
    {
      expectedVersion: 4,
      reason: "Duplicate",
      effectiveAmount: "0.00",
      submissionId: expect.any(String),
    },
  );
});

it("records partial and full refunds without reopening payment or correction", async () => {
  const user = await openOrder(cancelled);
  await user.press(button("Record refund"));
  expect(screen.getByLabelText("Amount (INR)")).toHaveDisplayValue("100.00");
  await user.press(screen.getByRole("radio", { name: "Cash" }));
  await replaceAmount(user, "100.01");
  expect(button("Save refund")).toBeDisabled();
  await replaceAmount(user, "0.01");
  await user.type(screen.getByLabelText("Reference (optional)"), "REF1");
  await user.type(screen.getByLabelText("Notes (optional)"), "In person");
  record({
    canCorrectPayments: false,
    refundDue: "99.99",
    refundedAmount: "0.01",
    refundStatus: "partially_refunded",
    refunds: [returned],
  });
  await user.press(button("Save refund"));
  expect(await screen.findByText("Due back · ₹99.99")).toBeVisible();
  expect(screen.getByText("In person")).toBeVisible();
  expect(screen.getByText("Ref. REF1")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /payment/i }),
  ).not.toBeOnTheScreen();
  expect(post).toHaveBeenCalledWith(endpoint + "/refunds", {
    amount: "0.01",
    refundMethod: "cash",
    reference: "REF1",
    notes: "In person",
    expectedVersion: 4,
    submissionId: expect.any(String),
  });
  await user.press(button("Record refund"));
  await replaceAmount(user, "1");
  await user.press(button("Refund in full"));
  await user.press(screen.getByRole("radio", { name: "UPI" }));
  record({
    refundDue: "0.00",
    refundedAmount: "100.00",
    refundStatus: "refunded",
    refunds: [
      {
        ...returned,
        id: "cd0553e6-0223-405a-8cb4-08fe0860ccfb",
        amount: "99.99",
        refundMethod: "upi",
        reference: null,
        notes: null,
      },
      returned,
    ],
  });
  await user.press(button("Save refund"));
  expect(await screen.findByText("Refunded · ₹100.00")).toBeVisible();
  expect(screen.getByText("Due back · ₹0.00")).toBeVisible();
  expect(screen.getByText("Collected · ₹100.00")).toBeVisible();
  expect(screen.getByText("Corrected to ₹100.00")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /payment|refund/i }),
  ).not.toBeOnTheScreen();
  expect(post).toHaveBeenLastCalledWith(endpoint + "/refunds", {
    amount: "99.99",
    refundMethod: "upi",
    expectedVersion: 5,
    submissionId: expect.any(String),
  });
});

it("closes a stale correction and refreshes the balance when another user records the first refund", async () => {
  const user = await openOrder(cancelled);
  await user.press(screen.getByRole("button", { name: /^Correct payment/ }));
  await replaceAmount(user, "95");
  await user.type(screen.getByLabelText("Reason"), "Check");
  current = {
    ...current,
    canCorrectPayments: false,
    refundStatus: "partially_refunded",
    refundDue: "99.99",
    refundedAmount: "0.01",
    refunds: [returned],
    version: 5,
  };
  post.mockResolvedValueOnce(response({ error: "Order changed" }, 409));
  await user.press(button("Save correction"));
  expect(await screen.findByText(/The order changed/)).toBeVisible();
  expect(await screen.findByText("Due back · ₹99.99")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /payment|correction/i }),
  ).not.toBeOnTheScreen();
  expect(post).toHaveBeenCalledTimes(1);
});

it("retries a lost refund response explicitly and shows its receipt if detail refresh fails", async () => {
  const user = await openOrder(cancelled);
  await user.press(button("Record refund"));
  await user.press(screen.getByRole("radio", { name: "Cash" }));
  await replaceAmount(user, "0.01");
  post.mockRejectedValueOnce(new Error("Connection dropped"));
  await user.press(button("Save refund"));
  expect(await screen.findByText(/Couldn’t confirm the result/)).toBeVisible();
  expect(screen.getByLabelText("Amount (INR)")).toHaveDisplayValue("0.01");
  expect(post).toHaveBeenCalledTimes(1);
  get.mockRejectedValueOnce(new Error("Refresh failed"));
  record({
    canCorrectPayments: false,
    refundDue: "99.99",
    refundedAmount: "0.01",
    refundStatus: "partially_refunded",
    refunds: [returned],
  });
  await user.press(button("Save refund"));
  expect(
    await screen.findByText(
      /Refund recorded.*Partially refunded.*Due back ₹99.99/,
    ),
  ).toBeVisible();
  expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
  expect(
    screen.queryByRole("button", { name: /^Correct payment/ }),
  ).not.toBeOnTheScreen();
  await user.press(await screen.findByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Refunded · ₹0.01")).toBeVisible();
});
