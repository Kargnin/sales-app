import "react-native-reanimated";
import { act, screen, userEvent, waitFor } from "@testing-library/react-native";
import { onlineManager } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import { router } from "expo-router";
import {
  createOrderSchema,
  fieldVisitSchema,
  orderDraftSchema,
  orderReceiptSchema,
  salesmanOrderDetailSchema,
  type CreateOrderInput,
  type OrderDraft,
  type Product,
} from "@sales-app/shared";
import { queryClient } from "../../lib/queryClient";
import { useOrderDraft } from "../../stores/orderDraft";
import { mockFiles } from "../../test/order-files";
import { orderDetail } from "../../test/order-detail";
import { emptyFieldActivity, shopAdmin, store } from "../../test/shop-fixtures";
import { visitDetail, visitTeam } from "../../test/visit-detail";

jest.unmock("expo-router");
jest.unmock("react-native-safe-area-context");
jest.mock("../../../global.css", () => ({}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("expo-network", () => ({
  addNetworkStateListener: () => ({ remove: jest.fn() }),
}));
jest.mock(
  "expo-file-system",
  () => require("../../test/order-files").orderFiles,
);

const seller = {
  ...shopAdmin,
  role: "salesman",
  username: "Ravi",
  id: visitDetail.salesmanId,
} as const;
const visit = fieldVisitSchema.strip().parse({
  ...visitDetail,
  orderId: null,
  sessionStatus: "active",
  endedAt: null,
  reviewStatus: "pending_completion",
  failureReasons: [],
});
const session = { shopAvailable: true, order: null };
const line = orderDetail.items[0];
const product: Product = {
  id: line.productId,
  tenantId: seller.tenantId,
  name: line.productNameSnapshot,
  sellingPrice: line.unitSellingPrice,
  version: 1,
  createdAt: store.createdAt,
  updatedAt: store.createdAt,
  createdByUserId: shopAdmin.id,
  updatedByUserId: shopAdmin.id,
  archivedAt: null,
  archivedByUserId: null,
};
const items = [{ productId: product.id, quantity: 2 }];
const orderPath = "/field/orders/new";
const linkedPath = orderPath + "?visitId=" + visit.id;
const shopPath = "/field/shops/" + store.id;
const visitPath = "/field/visits/" + visit.id;
const detailEndpoint = "/api/orders/" + orderDetail.id;
const originalFetch = globalThis.fetch;
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const open = (initialUrl: string) => renderRouter("./app", { initialUrl });
const press = async (name: string | RegExp) =>
  userEvent
    .setup()
    .press(await screen.findByRole("button", { name, disabled: false }));
const online = (value: boolean) => act(() => onlineManager.setOnline(value));
const readVisit = jest.fn();
const preview = jest.fn();
const place = jest.fn();
const submission = jest.fn();
const receipt = jest.fn();
const { pagination } = visitTeam;

function price(draft: OrderDraft, version = product.version) {
  return reply({
    ...draft,
    shopName: store.name,
    totalAmount: line.subtotal,
    items: [{ ...line, expectedProductVersion: version }],
  });
}

function accept(input: CreateOrderInput, preparing = false) {
  const order = orderReceiptSchema.strip().parse({
    ...orderDetail,
    submissionId: input.submissionId,
    createdByUserId: seller.id,
    intakeMethod: input.intakeMethod,
    visitId: input.visitId ?? null,
  });
  const history = orderDetail.history.map(
    ({ actorUserId, reason, ...event }) => event,
  );
  receipt.mockImplementation(() =>
    reply(
      salesmanOrderDetailSchema.strip().parse({
        ...order,
        shopAvailable: true,
        visit: input.visitId
          ? {
              startedAt: visit.startedAt,
              reviewStatus: "auto_verified",
              resolvedAt: order.createdAt,
              lateCompletedAt: null,
            }
          : null,
        ...(preparing && { version: 2, fulfilmentStage: "preparing" }),
        payments: [],
        refunds: [],
        history,
      }),
    ),
  );
  return reply(order, 201);
}

beforeEach(() => {
  readVisit.mockImplementation(() =>
    reply({ ...session, serverTime: visit.startedAt, visit }),
  );
  preview.mockImplementation(price);
  place.mockImplementation(accept);
  globalThis.fetch = jest.fn(
    async (url: RequestInfo | URL, config?: RequestInit) => {
      const { pathname } = new URL(String(url));
      if (pathname === "/api/users/me") return reply(seller);
      if (pathname === "/api/dashboard/metrics")
        return reply(emptyFieldActivity);
      if (pathname === "/api/shops")
        return reply({ shops: [store], pagination });
      if (pathname === "/api/shops/" + store.id) return reply(store);
      if (pathname === "/api/products")
        return reply({ products: [product], pagination });
      if (pathname === "/api/visits/sessions/" + visit.id) return readVisit();
      if (pathname === "/api/visits/sessions")
        return reply({
          visitor: null,
          serverTime: visit.startedAt,
          sessions: [],
          pagination: { ...pagination, totalCount: 0, totalPages: 0 },
        });
      if (pathname === "/api/notifications/unread-count")
        return reply({ unreadCount: 0 });
      if (pathname === "/api/orders/preview")
        return preview(
          orderDraftSchema.parse(JSON.parse(String(config?.body))),
        );
      if (pathname === "/api/orders")
        return place(createOrderSchema.parse(JSON.parse(String(config?.body))));
      if (pathname.startsWith("/api/orders/submissions/"))
        return submission(pathname.split("/").at(-1));
      if (pathname === detailEndpoint) return receipt();
      if (pathname === detailEndpoint + "/signing")
        return reply({
          orderId: orderDetail.id,
          status: "disabled",
          updatedAt: null,
        });
      throw new Error("Unexpected endpoint " + pathname);
    },
  );
});
afterEach(() => {
  queryClient.clear();
  onlineManager.setOnline(true);
  globalThis.fetch = originalFetch;
  mockFiles.clear();
  for (const mock of [readVisit, preview, place, submission, receipt])
    mock.mockReset();
  jest.clearAllMocks();
});

async function review() {
  const user = userEvent.setup();
  await user.type(
    await screen.findByLabelText("Quantity for " + product.name),
    "2",
  );
  await press("Review order");
  expect(await screen.findByText(/ask the Admin to cancel/)).toBeVisible();
}

it.each([
  ["/orders/new", seller],
  [linkedPath, shopAdmin],
] as const)(
  "guards %s before any catalog or visit requests",
  async (route, user) => {
    jest.mocked(globalThis.fetch).mockResolvedValueOnce(reply(user));
    await open(route);
    expect(await screen.findByText("Access denied")).toBeVisible();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  },
);

it.each([linkedPath + "&shopId=" + store.id, orderPath + "?visitId=invalid"])(
  "rejects ambiguous or invalid links without changing intake (%s)",
  async (path) => {
    await open(path);
    expect(
      await screen.findByText("This order link is invalid."),
    ).toBeVisible();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  },
);

it("checks the visitor and finished state before showing products", async () => {
  readVisit
    .mockImplementationOnce(() =>
      reply({
        ...session,
        serverTime: visit.startedAt,
        visit: { ...visit, salesmanId: shopAdmin.id },
      }),
    )
    .mockImplementationOnce(() =>
      reply({
        ...session,
        serverTime: visit.expiresAt,
        visit: {
          ...visit,
          sessionStatus: "completed",
          endedAt: visit.expiresAt,
        },
      }),
    );
  await open(linkedPath);
  expect(await screen.findByText("Couldn’t verify this visit.")).toBeVisible();
  expect(screen.queryByText(visit.notes!)).not.toBeOnTheScreen();
  await press("Retry");
  expect(
    await screen.findByText("This visit has already finished."),
  ).toBeVisible();
  expect(screen.queryByText(product.name)).not.toBeOnTheScreen();
});

it("opens an available shop, prices direct phone intake and replaces the form with the actual receipt", async () => {
  await open(shopPath);
  await press("Phone order");
  await review();
  expect(screen.getByText("Phone · Direct order")).toBeVisible();
  expect(preview).toHaveBeenCalledWith({
    shopId: store.id,
    intakeMethod: "phone",
    items,
  });
  await press("Place order");
  expect(place).toHaveBeenCalledWith({
    shopId: store.id,
    intakeMethod: "phone",
    submissionId: expect.any(String),
    items: [{ ...items[0], expectedProductVersion: 1 }],
  });
  expect(await screen.findByText("Created by you · Ravi")).toBeVisible();
  expect(readVisit).not.toHaveBeenCalled();
  expect(mockFiles.size).toBe(0);
  await press("Back");
  expect(await screen.findByText("Reference location")).toBeVisible();
});

it("distinguishes an acknowledged order from a failed receipt refresh", async () => {
  await open(shopPath);
  await press("Phone order");
  await review();
  receipt.mockRejectedValueOnce(new TypeError("offline"));
  await press("Place order");
  expect(
    await screen.findByText(
      "Order submitted. Retry to load the latest details.",
    ),
  ).toBeVisible();
  expect(mockFiles.size).toBe(0);
  await press("Retry");
  expect(await screen.findByText("Created by you · Ravi")).toBeVisible();
  expect(place).toHaveBeenCalledTimes(1);
});

it("binds in-person intake to the session through repricing and refreshes completion on return", async () => {
  await open(visitPath);
  await press("Finish with Order");
  await review();
  expect(screen.getByText(/In person · Visit started/)).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Change shop" }),
  ).not.toBeOnTheScreen();
  expect(preview).toHaveBeenCalledWith({
    shopId: store.id,
    intakeMethod: "in_person",
    items,
  });
  place.mockImplementationOnce(() =>
    reply({ error: "Price changed", current: { ...product, version: 2 } }, 409),
  );
  preview.mockImplementationOnce((draft) => price(draft, 2));
  await press("Place order and finish visit");
  expect(await screen.findByText(/A product changed/)).toBeVisible();
  expect(place).toHaveBeenCalledTimes(1);
  expect(receipt).not.toHaveBeenCalled();
  place.mockImplementationOnce((input) => {
    readVisit.mockImplementation(() =>
      reply({
        shopAvailable: true,
        order: { cancelledAt: null, activeHolds: [] },
        serverTime: visit.expiresAt,
        visit: {
          ...visit,
          sessionStatus: "completed",
          reviewStatus: "auto_verified",
          resolvedAt: visit.expiresAt,
          endedAt: visit.expiresAt,
          orderId: orderDetail.id,
        },
      }),
    );
    return accept(input);
  });
  await press("Confirm updated order");
  expect(place).toHaveBeenLastCalledWith({
    shopId: store.id,
    visitId: visit.id,
    intakeMethod: "in_person",
    submissionId: expect.any(String),
    items: [{ ...items[0], expectedProductVersion: 2 }],
  });
  expect(await screen.findByText("Created by you · Ravi")).toBeVisible();
  expect(screen.getByText(/^Linked visit/)).toBeVisible();
  await press("Back");
  expect(await screen.findByText("GPS verified")).toBeVisible();
  await press("View order");
  await waitFor(() => expect(receipt).toHaveBeenCalledTimes(2));
});

it("stops pricing when the visit finishes elsewhere, preserving only Product quantities", async () => {
  await open(linkedPath);
  await press("Increase " + product.name);
  readVisit.mockImplementationOnce(() =>
    reply({
      ...session,
      serverTime: visit.expiresAt,
      visit: {
        ...visit,
        sessionStatus: "force_closed",
        endedAt: visit.expiresAt,
        lateCompletedAt: visit.expiresAt,
      },
    }),
  );
  await press("Review order");
  expect(
    await screen.findByText("This visit has already finished."),
  ).toBeVisible();
  expect(preview).not.toHaveBeenCalled();
  expect(place).not.toHaveBeenCalled();
  expect([...mockFiles.values()]).toEqual([
    JSON.stringify([{ productId: product.id, quantity: 1 }]),
  ]);
});

it("blocks review on reconnect if the Salesman no longer has Visit access", async () => {
  await open(linkedPath);
  await review();
  await online(false);
  expect(
    screen.getByRole("button", { name: "Place order and finish visit" }),
  ).toBeDisabled();
  readVisit.mockImplementation(() =>
    reply({ error: "Visit unavailable" }, 403),
  );
  await online(true);
  expect(await screen.findByText("This visit is unavailable.")).toBeVisible();
  expect(screen.queryByText(product.name)).not.toBeOnTheScreen();
  expect(place).not.toHaveBeenCalled();
});

it("rejects an acknowledgement for a different Visit and requires a status check", async () => {
  await open(linkedPath);
  await review();
  place.mockImplementationOnce((input) =>
    accept({ ...input, visitId: store.id }),
  );
  await press("Place order and finish visit");
  expect(await screen.findByText("Submission unconfirmed")).toBeVisible();
  expect(receipt).not.toHaveBeenCalled();
  expect(useOrderDraft.getState().submissionId).toBe(
    place.mock.calls[0][0].submissionId,
  );
});
it("uses the original submission after a missing receipt, even when expired, with no replay on reconnect", async () => {
  const late = { ...visit, sessionStatus: "expired", endedAt: visit.expiresAt };
  readVisit.mockImplementation(() =>
    reply({ ...session, serverTime: visit.expiresAt, visit: late }),
  );
  await open(linkedPath);
  await review();
  expect(screen.getByText(/Expired · A late order/)).toBeVisible();
  place.mockRejectedValueOnce(new TypeError("lost acknowledgement"));
  await press("Place order and finish visit");
  expect(await screen.findByText("Submission unconfirmed")).toBeVisible();
  await online(false);
  expect(
    screen.getByRole("button", { name: "Check submission" }),
  ).toBeDisabled();
  await online(true);
  expect(place).toHaveBeenCalledTimes(1);
  expect(submission).not.toHaveBeenCalled();
  submission.mockImplementationOnce((submissionId) =>
    reply({ submissionId, orderId: null }),
  );
  await press("Check submission");
  await press("Review order");
  await press("Place order and finish visit");
  expect(place.mock.calls[1]).toEqual(place.mock.calls[0]);
});

it("finds a lost order from Shops after restart without persisting Shop, Visit, price, or evidence", async () => {
  await open(linkedPath);
  await review();
  place.mockImplementationOnce((input) => {
    accept(input, true);
    throw new Error("lost");
  });
  await press("Place order and finish visit");
  expect(await screen.findByText("Submission unconfirmed")).toBeVisible();
  const submissionId = place.mock.calls[0][0].submissionId;
  expect([...mockFiles.values()]).toEqual([
    JSON.stringify(items),
    submissionId,
  ]);
  await screen.unmount();
  await open("/field");
  await press("Check submission");
  submission.mockImplementationOnce(() =>
    reply({ submissionId, orderId: orderDetail.id }),
  );
  await press("Check submission");
  expect(submission).toHaveBeenCalledWith(submissionId);
  expect(place).toHaveBeenCalledTimes(1);
  expect(await screen.findByText("Preparing · Current")).toBeVisible();
  expect(mockFiles.size).toBe(0);
  expect(useOrderDraft.getState().items).toEqual([]);
});

it("exits a linked order back to the original visit and requires an explicit destination for a restored draft", async () => {
  await open(visitPath);
  await press("Finish with Order");
  await press("Increase " + product.name);
  await act(() => router.back());
  expect(await screen.findByText("Visit in progress")).toBeVisible();
  await screen.unmount();
  await open("/field");
  await press("Resume order draft");
  expect(await screen.findByText(/Choose the original visit/)).toBeVisible();
  await press(/^Select Shree/);
  await press("Use draft for this phone order");
  expect(
    await screen.findByLabelText("Quantity for " + product.name),
  ).toHaveDisplayValue("1");
  expect(preview).not.toHaveBeenCalled();
  expect(place).not.toHaveBeenCalled();
});
