import { act, render, screen, userEvent } from "@testing-library/react-native";
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { Share } from "react-native";
import { setStringAsync } from "expo-clipboard";
import { printAsync } from "expo-print";
import type { OrderSummary } from "@sales-app/shared";
import { OrderSummaryActions } from "../../features/orders/order-summary-actions";
import { FIREBASE_SETTINGS } from "../../lib/constants";
import { queryClient } from "../../lib/queryClient";
import { useAuthStore } from "../../stores/authStore";
import { orderDetail } from "../../test/order-detail";
import { shopAdmin } from "../../test/shop-fixtures";

jest.mock("../../lib/constants", () => ({
  ...jest.requireActual("../../lib/constants"),
  API_BASE_URL: "https://api.test",
}));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));
jest.mock("expo-print", () => ({ printAsync: jest.fn() }));
jest.mock("expo-router", () => ({ useIsFocused: () => true }));

const shareUrl = "https://shop.test/order#" + "x".repeat(43);
const order = { ...orderDetail, shareUrl };
const summary: OrderSummary = {
  id: order.id,
  businessName: "Soap & Co.",
  shopName: "Corner Goods",
  disclaimer: "Not a tax invoice",
  createdAt: order.createdAt,
  updatedAt: order.updatedAt,
  cancellationWindowExpiresAt: order.cancellationWindowExpiresAt,
  cancellationAction: "request",
  cancellationRequest: null,
  cancelledAt: null,
  fulfilmentStage: "preparing",
  paymentStatus: "partially_paid",
  paidAmount: "100.03",
  outstandingAmount: "150.97",
  refundStatus: null,
  refundedAmount: "0.00",
  refundDue: "0.00",
  totalAmount: "251.00",
  items: [
    {
      productNameSnapshot: "Rose <soap>",
      quantity: 2,
      unitSellingPrice: "125.50",
      subtotal: "251.00",
    },
  ],
};

const originalFetch = globalThis.fetch;
const request = jest.fn();
const button = (name: string) => screen.getByRole("button", { name });
const response = (body: unknown) => new Response(JSON.stringify(body));

beforeEach(() => {
  Object.assign(FIREBASE_SETTINGS, {
    projectId: "demo-sales-app",
    authHost: "127.0.0.1:19089",
    dbHost: "127.0.0.1:18180",
  });
  useAuthStore.setState({ status: "signedIn", user: shopAdmin });
  globalThis.fetch = request;
  jest.spyOn(Share, "share");
});
afterEach(() => {
  queryClient.clear();
  onlineManager.setOnline(true);
  jest.restoreAllMocks();
  jest.resetAllMocks();
  globalThis.fetch = originalFetch;
});

it("explains why an open preview cannot print offline and hides the summary after a denial", async () => {
  const user = userEvent.setup();
  let resolve!: (result: Response) => void;
  request.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  await render(
    <QueryClientProvider client={queryClient}>
      <OrderSummaryActions order={order} disabled={false} />
    </QueryClientProvider>,
  );
  await user.press(button("Preview and print"));
  expect(screen.getByLabelText("Loading Order Summary")).toBeVisible();
  expect(screen.queryByText("Print summary")).not.toBeOnTheScreen();
  await act(() => resolve(response(summary)));
  expect(await screen.findByText(summary.disclaimer)).toBeVisible();
  await act(() => onlineManager.setOnline(false));
  expect(button("Print summary")).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent(
    /Reconnect to update and print/,
  );
  request.mockResolvedValueOnce(
    new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }),
  );
  await act(() => onlineManager.setOnline(true));
  expect(
    await screen.findByText("This Order Summary is unavailable."),
  ).toBeVisible();
  expect(screen.queryByText(summary.disclaimer)).not.toBeOnTheScreen();
  expect(screen.queryByText("Print summary")).not.toBeOnTheScreen();
  expect(printAsync).not.toHaveBeenCalled();
  expect(button("Close")).toBeEnabled();
});

it.each([
  { projectId: "sales-cloud", authHost: undefined, dbHost: undefined },
  { projectId: "sales-cloud" },
  { authHost: undefined },
  { dbHost: undefined },
])(
  "withholds status links outside a complete demo setup (%o)",
  async (settings) => {
    Object.assign(FIREBASE_SETTINGS, settings);
    await render(<OrderSummaryActions order={order} disabled={false} />);
    expect(screen.getByText(/status link is unavailable/)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /share|copy/i }),
    ).not.toBeOnTheScreen();
    expect(button("Preview and print")).toBeEnabled();
  },
);

it("only shares the supplied link on demand and reports chooser, cancellation and copy results", async () => {
  const user = userEvent.setup();
  jest
    .mocked(Share.share)
    .mockResolvedValueOnce({ action: Share.dismissedAction })
    .mockResolvedValueOnce({ action: Share.sharedAction })
    .mockRejectedValueOnce(new Error(shareUrl));
  jest
    .mocked(setStringAsync)
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true);
  await render(<OrderSummaryActions order={order} disabled />);
  expect(button("Copy status link")).toBeDisabled();
  expect(button("Share status link")).toBeDisabled();
  expect(button("Preview and print")).toBeDisabled();
  await screen.rerender(<OrderSummaryActions order={order} disabled={false} />);
  expect(Share.share).not.toHaveBeenCalled();
  expect(setStringAsync).not.toHaveBeenCalled();
  for (const result of [
    "Sharing cancelled.",
    "Share sheet opened.",
    "Couldn’t open the share sheet.",
  ]) {
    await user.press(button("Share status link"));
    expect(screen.getByText(result)).toBeVisible();
    expect(Share.share).toHaveBeenLastCalledWith({ message: shareUrl });
  }
  for (const result of ["Couldn’t copy the link.", "Status link copied."]) {
    await user.press(button("Copy status link"));
    expect(screen.getByText(result)).toBeVisible();
    expect(setStringAsync).toHaveBeenLastCalledWith(shareUrl);
  }
  expect(
    screen.queryByText(/sent|delivered|shop\.test/i),
  ).not.toBeOnTheScreen();
  expect(request).not.toHaveBeenCalled();
});

it("previews the authenticated summary and prints only escaped public facts at their exact prices", async () => {
  const user = userEvent.setup();
  request.mockResolvedValueOnce(response(summary));
  await render(
    <QueryClientProvider client={queryClient}>
      <OrderSummaryActions order={order} disabled={false} />
    </QueryClientProvider>,
  );
  expect(request).not.toHaveBeenCalled();
  await user.press(button("Preview and print"));
  expect(await screen.findByText(summary.disclaimer)).toBeVisible();
  expect(request).toHaveBeenCalledWith(
    "https://api.test/api/orders/" + order.id + "/summary",
    expect.objectContaining({
      method: "GET",
      headers: expect.objectContaining({ "X-Expected-User": shopAdmin.id }),
    }),
  );
  for (const text of [
    "Rose <soap>",
    "2 × ₹125.50",
    "₹100.03",
    "₹150.97",
    "Partially paid",
    /Request before dispatch/,
  ])
    expect(screen.getByText(text)).toBeVisible();
  expect(printAsync).not.toHaveBeenCalled();
  await user.press(button("Print summary"));
  const html = jest.mocked(printAsync).mock.calls[0][0].html;
  for (const text of [
    "Soap &amp; Co.",
    "Corner Goods",
    "Rose &lt;soap&gt;",
    "Order #971E92C5",
    summary.disclaimer,
    "₹125.50",
    "₹251.00",
    "₹100.03",
    "₹150.97",
    "Preparing",
  ])
    expect(html).toContain(text);
  for (const privateValue of [
    order.items[0].productId,
    shopAdmin.id,
    order.shopId,
    shareUrl,
    "<soap>",
    "GST",
    "signing",
  ])
    expect(html).not.toContain(privateValue);
});

it("withholds sharing on an inactive link, rejects private payloads and retries the preview", async () => {
  const user = userEvent.setup();
  request
    .mockResolvedValueOnce(
      response({ ...summary, recipientEmail: "private@test.org" }),
    )
    .mockResolvedValueOnce(
      response({
        ...summary,
        cancelledAt: summary.updatedAt,
        cancellationAction: null,
        cancellationRequest: "approved",
        outstandingAmount: "0.00",
        refundStatus: "partially_refunded",
        refundedAmount: "73.04",
        refundDue: "26.99",
      }),
    );
  await render(
    <QueryClientProvider client={queryClient}>
      <OrderSummaryActions order={orderDetail} disabled={false} />
    </QueryClientProvider>,
  );
  expect(screen.getByText(/status link is unavailable/)).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /share|copy/i }),
  ).not.toBeOnTheScreen();
  await user.press(button("Preview and print"));
  await user.press(await screen.findByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Partially refunded")).toBeVisible();
  expect(screen.getByText("Approved")).toBeVisible();
  expect(screen.getByText("₹73.04")).toBeVisible();
  expect(screen.getByText("₹26.99")).toBeVisible();
  jest.mocked(printAsync).mockRejectedValueOnce(new Error("Print failure"));
  await user.press(button("Print summary"));
  expect(screen.getByText(/Printing was cancelled/)).toBeVisible();
  await user.press(button("Close"));
  expect(screen.queryByText("Print summary")).not.toBeOnTheScreen();
});
