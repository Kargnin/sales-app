import { act, render, screen, userEvent } from "@testing-library/react-native";
import { QueryClientProvider } from "@tanstack/react-query";
import { Share } from "react-native";
import { setStringAsync } from "expo-clipboard";
import {
  requestOrderSignatureBodySchema,
  type OrderSignatureStatus,
} from "@sales-app/shared";
import { OrderSigning } from "../../features/orders/order-signing";
import { queryClient } from "../../lib/queryClient";
import { useAuthStore } from "../../stores/authStore";
import { orderDetail } from "../../test/order-detail";
import { shopAdmin } from "../../test/shop-fixtures";

jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));
jest.mock("expo-router", () => ({ useIsFocused: () => true }));

const orderId = orderDetail.id;
const endpoint = `https://api.test/api/orders/${orderId}/signing`;
const signingUrl = "https://app.documenso.com/sign/test-only";
const recipientEmail = "shop@example.test";
const link = { orderId, signingUrl };
const originalFetch = globalThis.fetch;
const request = jest.fn();
const response = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status });
const statusResponse = (status: OrderSignatureStatus["status"]) =>
  response({ orderId, status, updatedAt: null });
const button = (name: string) => screen.getByRole("button", { name });
const field = () => screen.getByLabelText("Recipient email");
const panel = (disabled = false) => (
  <QueryClientProvider client={queryClient}>
    <OrderSigning order={orderDetail} disabled={disabled} />
  </QueryClientProvider>
);

beforeEach(() => {
  useAuthStore.setState({ status: "signedIn", user: shopAdmin });
  globalThis.fetch = request;
  jest
    .spyOn(Share, "share")
    .mockResolvedValue({ action: Share.dismissedAction });
  jest.mocked(setStringAsync).mockResolvedValue(true);
});
afterEach(() => {
  queryClient.clear();
  jest.restoreAllMocks();
  jest.resetAllMocks();
  globalThis.fetch = originalFetch;
});

async function start() {
  const user = userEvent.setup();
  request.mockResolvedValueOnce(statusResponse("not_requested"));
  await render(panel());
  expect(await screen.findByText(/accepted on submission/)).toBeVisible();
  expect(screen.queryByLabelText("Recipient email")).not.toBeOnTheScreen();
  await user.press(button("Request signature"));
  expect(screen.getByText(/No email is sent/)).toBeVisible();
  return user;
}

it("asks only on demand, validates the email and shares the signing link only on explicit taps", async () => {
  const user = await start();
  await user.type(field(), "wrong");
  await user.press(button("Create signing link"));
  expect(screen.getByRole("alert")).toBeVisible();
  await user.press(button("Cancel request"));
  await user.press(button("Request signature"));
  expect(field()).toHaveDisplayValue("");
  await user.type(field(), " SHOP@example.test ");
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    endpoint,
    expect.objectContaining({ method: "GET" }),
  );
  request.mockResolvedValueOnce(response(link));
  await user.press(button("Create signing link"));
  expect(await screen.findByText("Awaiting signature")).toBeVisible();
  const [path, init] = request.mock.calls[1];
  expect([path, init.method]).toEqual([endpoint, "POST"]);
  expect(requestOrderSignatureBodySchema.parse(JSON.parse(init.body))).toEqual({
    recipientEmail,
    submissionId: expect.any(String),
  });
  expect(screen.queryByLabelText("Recipient email")).not.toBeOnTheScreen();
  expect(Share.share).not.toHaveBeenCalled();
  expect(setStringAsync).not.toHaveBeenCalled();
  await user.press(button("Share signing link"));
  expect(Share.share).toHaveBeenCalledWith({ message: signingUrl });
  expect(screen.getByText("Sharing cancelled.")).toBeVisible();
  await user.press(button("Copy signing link"));
  expect(setStringAsync).toHaveBeenCalledWith(signingUrl);
  expect(screen.getByText("Signing link copied.")).toBeVisible();
  expect(request).toHaveBeenCalledTimes(2);
  const cached = JSON.stringify(queryClient.getQueriesData({}));
  for (const secret of [signingUrl, recipientEmail]) {
    expect(cached).not.toContain(secret);
    expect(screen.queryByText(secret)).not.toBeOnTheScreen();
  }
  expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
  request.mockResolvedValueOnce(statusResponse("signed"));
  await user.press(button("Check signature status"));
  expect(await screen.findByText("Signed")).toBeVisible();
  expect(screen.queryByText("Copy signing link")).not.toBeOnTheScreen();
});

it("reuses the same intent on explicit retry after an interrupted request and never replays on reconnect", async () => {
  const user = await start();
  await user.type(field(), recipientEmail);
  let reject!: () => void;
  request.mockReturnValueOnce(
    new Promise((_, fail) => {
      reject = () => fail(new Error(signingUrl));
    }),
  );
  await user.press(button("Create signing link"));
  expect(button("Create signing link")).toBeBusy();
  expect(button("Cancel request")).toBeDisabled();
  await act(reject);
  expect(await screen.findByText(/Retry with the same email/)).toBeVisible();
  expect(field()).toHaveDisplayValue(recipientEmail);
  expect(field()).toBeDisabled();
  await screen.rerender(panel(true));
  expect(button("Retry request")).toBeDisabled();
  await screen.rerender(panel());
  expect(request).toHaveBeenCalledTimes(2);
  request.mockResolvedValueOnce(response(link));
  await user.press(button("Retry request"));
  expect(await screen.findByText("Awaiting signature")).toBeVisible();
  expect(request.mock.calls[1][1].body).toBe(request.mock.calls[2][1].body);
});

it("distinguishes denied signing access from a temporary status failure", async () => {
  request.mockResolvedValueOnce(response({ error: signingUrl }, 403));
  await render(panel());
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /no longer have access/,
  );
  expect(screen.queryByText(signingUrl)).not.toBeOnTheScreen();
  expect(screen.queryByRole("button")).not.toBeOnTheScreen();
});

it("checks the original request after a conflict, then retrieves a pending link without another POST", async () => {
  const user = await start();
  request.mockResolvedValueOnce(response({ error: recipientEmail }, 409));
  await user.type(field(), recipientEmail);
  await user.press(button("Create signing link"));
  expect(
    await screen.findByText(/request changed or already exists/),
  ).toBeVisible();
  expect(screen.queryByText("Create signing link")).not.toBeOnTheScreen();
  request.mockResolvedValueOnce(statusResponse("pending"));
  await user.press(button("Check signature status"));
  const getLink = await screen.findByRole("button", {
    name: "Get signing link",
  });
  expect(request).toHaveBeenCalledTimes(3);
  request.mockResolvedValueOnce(response({ ...link, orderId: shopAdmin.id }));
  await user.press(getLink);
  expect(await screen.findByText(/Couldn’t get/)).toBeVisible();
  expect(screen.queryByText("Copy signing link")).not.toBeOnTheScreen();
  request.mockResolvedValueOnce(response(link));
  await user.press(getLink);
  expect(
    await screen.findByRole("button", { name: "Copy signing link" }),
  ).toBeEnabled();
  expect(request).toHaveBeenLastCalledWith(
    endpoint + "/link",
    expect.objectContaining({ method: "GET" }),
  );
  expect(
    request.mock.calls.filter(([, init]) => init.method === "POST"),
  ).toHaveLength(1);
});

it.each([
  ["disabled", /signing isn’t enabled/],
  ["declined", /declined to sign/],
  ["cancelled", /signing request was cancelled/],
  ["failed", /couldn’t verify a signature/],
  ["expired", /signing link expired/],
] as const)(
  "keeps the email and link actions hidden when %s",
  async (status, label) => {
    request.mockResolvedValueOnce(statusResponse(status));
    await render(panel());
    expect(await screen.findByText(label)).toBeVisible();
    expect(
      screen.queryByRole("button", {
        name: /Request signature|Retry signature request|signing link/,
      }),
    ).not.toBeOnTheScreen();
    expect(screen.queryByLabelText("Recipient email")).not.toBeOnTheScreen();
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it("retries status and an unfinished draft separately without exposing provider diagnostics", async () => {
  const user = userEvent.setup();
  request.mockResolvedValueOnce(response({ error: signingUrl }, 503));
  await render(panel());
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /order is unchanged/,
  );
  expect(screen.queryByText(signingUrl)).not.toBeOnTheScreen();
  request.mockResolvedValueOnce(statusResponse("draft"));
  await user.press(button("Retry signature check"));
  await user.press(
    await screen.findByRole("button", { name: "Retry signature request" }),
  );
  expect(request).toHaveBeenCalledTimes(2);
  await user.type(field(), recipientEmail);
  request.mockResolvedValueOnce(response(link));
  await user.press(button("Create signing link"));
  expect(await screen.findByText("Awaiting signature")).toBeVisible();
});

it("allows only Admin or Creator, suppresses stale actions, and clears the link on account change", async () => {
  const user = userEvent.setup();
  const creator = { ...shopAdmin, role: "salesman" as const };
  const colleague = { ...creator, id: orderDetail.shopId };
  useAuthStore.setState({ user: colleague });
  await render(panel());
  expect(screen.queryByText("Optional signature")).not.toBeOnTheScreen();
  await screen.rerender(panel(true));
  await act(() => useAuthStore.setState({ user: creator }));
  expect(request).not.toHaveBeenCalled();
  request.mockResolvedValueOnce(statusResponse("pending"));
  await screen.rerender(panel());
  request.mockResolvedValueOnce(response(link));
  await user.press(
    await screen.findByRole("button", { name: "Get signing link" }),
  );
  expect(
    await screen.findByRole("button", { name: "Share signing link" }),
  ).toBeEnabled();
  await screen.rerender(panel(true));
  expect(button("Copy signing link")).toBeDisabled();
  await act(() => useAuthStore.setState({ user: colleague }));
  expect(
    screen.queryByRole("button", { name: /signing link/ }),
  ).not.toBeOnTheScreen();
  expect(request).toHaveBeenCalledTimes(2);
});
