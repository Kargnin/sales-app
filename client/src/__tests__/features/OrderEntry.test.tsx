import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
} from "@testing-library/react-native";
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { BackHandler, Platform } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import {
  createOrderSchema,
  orderDraftSchema,
  type CreateOrderInput,
  type OrderDraft,
  type Product,
} from "@sales-app/shared";
import NewOrder from "../../../app/(admin)/orders/new";
import { queryClient } from "../../lib/queryClient";
import { hideKeyboard, showKeyboard } from "../../test/android-keyboard";
import { useAuthStore } from "../../stores/authStore";
import { updateOrderDraft, useOrderDraft } from "../../stores/orderDraft";
import {
  bakery,
  pendingReview,
  shopAdmin,
  store,
} from "../../test/shop-fixtures";

jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
jest.mock("expo-router/react-navigation", () => ({
  useHeaderHeight: () => 80,
}));
jest.mock("expo-router", () => ({
  router: { replace: jest.fn(), canGoBack: () => true, back: jest.fn() },
  useIsFocused: () => true,
  useLocalSearchParams: jest.fn(),
  useNavigation: () => ({ isFocused: () => true }),
  Stack: { Screen: ({ options }: any) => options.headerRight?.() ?? null },
}));

const mockFiles = new Map<string, string>();
jest.mock("expo-file-system", () => ({
  Paths: { document: "document", cache: "cache" },
  Directory: class {
    path: string;
    constructor(parent: string | { path: string }, child: string) {
      this.path =
        (typeof parent === "string" ? parent : parent.path) + "/" + child;
    }
    get exists() {
      return [...mockFiles.keys()].some((key) =>
        key.startsWith(this.path + "/"),
      );
    }
    create() {}
    delete() {
      for (const key of mockFiles.keys())
        if (key.startsWith(this.path + "/")) mockFiles.delete(key);
    }
  },
  File: class {
    path: string;
    constructor(parent: { path: string }, name: string) {
      this.path = parent.path + "/" + name;
    }
    get exists() {
      return mockFiles.has(this.path);
    }
    textSync() {
      return mockFiles.get(this.path);
    }
    write(value: string) {
      mockFiles.set(this.path, value);
    }
    delete() {
      mockFiles.delete(this.path);
    }
  },
}));

const api = jest.fn();
const original = globalThis.fetch;
const orderId = "f48bd16c-781b-4b41-92f5-ef340ecb6e23";
const product: Product = {
  id: "a9b9a7dd-4393-4d39-aaea-d0de33b6778e",
  tenantId: shopAdmin.tenantId,
  name: "Neem soap",
  sellingPrice: "12.50",
  createdAt: store.createdAt,
  updatedAt: store.createdAt,
  version: 2,
  createdByUserId: shopAdmin.id,
  updatedByUserId: shopAdmin.id,
  archivedAt: null,
  archivedByUserId: null,
};
const items = [{ productId: product.id, quantity: 2 }];
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
const previews: OrderDraft[] = [];
const posts: CreateOrderInput[] = [];
const lookup = jest.fn();
const submit = jest.fn();
let latest: Product;
function price(draft: OrderDraft) {
  const lines = draft.items.map((item) => ({
    ...item,
    expectedProductVersion: latest.version,
    productNameSnapshot: latest.name,
    unitSellingPrice: latest.sellingPrice,
    subtotal: (Number(latest.sellingPrice) * item.quantity).toFixed(2),
  }));
  return {
    ...draft,
    shopName: store.name,
    items: lines,
    totalAmount: lines[0].subtotal,
  };
}
function accepted(input: CreateOrderInput) {
  const { shopId, intakeMethod, submissionId } = input;
  const preview = price({ shopId, intakeMethod, items: input.items });
  return response(
    {
      ...preview,
      items: preview.items.map(({ expectedProductVersion, ...line }) => line),
      submissionId,
      id: orderId,
      createdByUserId: shopAdmin.id,
      businessName: shopAdmin.tenantName,
      fulfilmentStage: "not_started",
      activeHolds: [],
      paidAmount: "0.00",
      outstandingAmount: preview.totalAmount,
      paymentStatus: "unpaid",
      cancelledAt: null,
      refundStatus: null,
      refundedAmount: "0.00",
      refundDue: "0.00",
      cancellationRequest: null,
      visitId: null,
      createdAt: store.createdAt,
      updatedAt: store.createdAt,
      cancellationWindowExpiresAt: store.createdAt,
      version: 1,
      shareUrl: null,
    },
    201,
  );
}

async function open(shopId?: string) {
  jest.mocked(useLocalSearchParams).mockReturnValue(shopId ? { shopId } : {});
  await render(
    <QueryClientProvider client={queryClient}>
      <NewOrder />
    </QueryClientProvider>,
  );
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = async (name: string | RegExp) =>
  userEvent.setup().press(await screen.findByRole("button", { name }));
async function review() {
  await open(store.id);
  await press("Phone");
  await press("Increase Neem soap");
  await press("Review order");
  await screen.findByRole("button", { name: "Place order" });
}

beforeEach(async () => {
  latest = product;
  submit.mockImplementation(accepted);
  api.mockImplementation(async (url: string, config: RequestInit) => {
    const { pathname } = new URL(url);
    switch (pathname) {
      case "/api/users/me":
        return response(shopAdmin);
      case "/api/shops":
        return response({
          shops: [store, pendingReview.shop, bakery],
          pagination: pendingReview.pagination,
        });
      case "/api/shops/" + store.id:
        return response(store);
      case "/api/shops/" + bakery.id:
        return response({ ...bakery, approvalStatus: "rejected" });
      case "/api/products":
        return response({
          products: [product],
          pagination: pendingReview.pagination,
        });
      case "/api/orders/preview": {
        const draft = orderDraftSchema.parse(JSON.parse(String(config.body)));
        previews.push(draft);
        return response(price(draft));
      }
      case "/api/orders": {
        const input = createOrderSchema.parse(JSON.parse(String(config.body)));
        posts.push(input);
        return submit(input);
      }
      default:
        return lookup(pathname);
    }
  });
  globalThis.fetch = api;
  await useAuthStore.getState().hydrate();
});
afterEach(async () => {
  await useAuthStore.getState().logout();
  globalThis.fetch = original;
  mockFiles.clear();
  onlineManager.setOnline(true);
  previews.length = 0;
  posts.length = 0;
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

it("requires intake, rechecks an approved shop, searches, reviews edits and submits only server versions", async () => {
  await open();
  await press(/^Select Shree/);
  await screen.findByText(product.name);
  expect(api.mock.calls[1][0]).toContain("approvalStatus=approved");
  expect(api.mock.calls[2][0]).toContain("/api/shops/" + store.id);
  await fireEvent.changeText(
    screen.getByLabelText("Search products by name"),
    "Neem",
  );
  await waitFor(() =>
    expect(api.mock.calls.at(-1)?.[0]).toContain("limit=10&search=Neem"),
  );
  await press("Increase Neem soap");
  expect(button("Review order")).toBeDisabled();
  await press("Phone");
  await press("Review order");
  expect(await screen.findByText(/Once submitted/)).toBeOnTheScreen();
  expect(screen.getByText("Creator · Owner")).toBeOnTheScreen();
  await press("Increase Neem soap");
  expect(
    screen.queryByRole("button", { name: "Place order" }),
  ).not.toBeOnTheScreen();
  await press("Recheck total");
  expect(await screen.findAllByText("₹25.00")).toHaveLength(2);
  expect(previews[1]).toEqual({
    shopId: store.id,
    intakeMethod: "phone",
    items,
  });
  expect(posts).toHaveLength(0);
  await press("Place order");
  expect(posts).toEqual([
    {
      shopId: store.id,
      intakeMethod: "phone",
      submissionId: expect.any(String),
      items: [{ ...items[0], expectedProductVersion: product.version }],
    },
  ]);
  expect(router.replace).toHaveBeenCalledWith({
    pathname: "/(admin)/orders/[id]",
    params: { id: orderId },
  });
  expect(mockFiles.size).toBe(0);
});

it("keeps Review order above the Android keyboard beneath the native header", async () => {
  jest.replaceProperty(Platform, "OS", "android");
  await open(store.id);
  await press("Phone");
  await press("Increase Neem soap");
  await userEvent
    .setup()
    .type(screen.getByLabelText("Search products by name"), "Neem", {
      skipBlur: true,
    });
  await showKeyboard(80);
  expect(screen.root).toHaveStyle({ paddingBottom: 300 });
  await press("Review order");
  await hideKeyboard();
  expect(screen.root).toHaveStyle({ paddingBottom: 0 });
  expect(await screen.findByText("Place order")).toBeVisible();
});

it("blocks an unavailable preselected shop", async () => {
  await open(bakery.id);
  expect(await screen.findByText(/unavailable for orders/)).toBeOnTheScreen();
  expect(screen.queryByText(product.name)).not.toBeOnTheScreen();
  await press("Change shop");
  expect(await screen.findByText(store.name)).toBeOnTheScreen();
});

it("distinguishes offline selection from loading and keeps the draft when products fail to refresh", async () => {
  onlineManager.setOnline(false);
  await open();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Reconnect to load shops.",
  );
  expect(screen.queryByLabelText("Loading shops")).not.toBeOnTheScreen();
  expect(screen.queryByText(/No approved shops/)).not.toBeOnTheScreen();
  await act(() => onlineManager.setOnline(true));
  await press(/^Select Shree/);
  await press("Phone");
  await press("Increase Neem soap");
  const queryKey = [shopAdmin.tenantId, shopAdmin.id, "products"];
  api.mockRejectedValueOnce(new TypeError("Network error"));
  await act(() => queryClient.invalidateQueries({ queryKey }));
  expect(await screen.findByText(/Showing saved products/)).toBeVisible();
  expect(screen.getByLabelText("Quantity for Neem soap")).toHaveDisplayValue(
    "1",
  );
  let resolve!: (result: Response) => void;
  api.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  await press("Retry");
  expect(button("Retry")).toBeBusy();
  await act(() =>
    resolve(
      response({ products: [product], pagination: pendingReview.pagination }),
    ),
  );
  await waitFor(() =>
    expect(screen.queryByRole("alert")).not.toBeOnTheScreen(),
  );
  expect(button("Review order")).toBeEnabled();
  expect(screen.getByLabelText("Quantity for Neem soap")).toHaveDisplayValue(
    "1",
  );
  expect(posts).toHaveLength(0);
});

it.each([
  { resource: "shops", empty: /No approved shops/ },
  { resource: "products", empty: /No active products/ },
])(
  "hides cached empty $resource in order selection when offline",
  async ({ resource, empty }) => {
    if (resource === "products") api.mockResolvedValueOnce(response(store));
    api.mockResolvedValueOnce(
      response({
        [resource]: [],
        pagination: {
          ...pendingReview.pagination,
          totalCount: 0,
          totalPages: 0,
        },
      }),
    );
    await open(resource === "products" ? store.id : undefined);
    expect(await screen.findByText(empty)).toBeVisible();
    await act(() => onlineManager.setOnline(false));
    expect(screen.queryByText(empty)).not.toBeOnTheScreen();
    expect(
      screen.getByText(`You’re offline. Reconnect to refresh ${resource}.`),
    ).toBeVisible();
  },
);

it("asks to reconnect instead of waiting indefinitely for a preselected shop", async () => {
  onlineManager.setOnline(false);
  await open(store.id);
  expect(screen.getByRole("alert")).toHaveTextContent(
    /Reconnect to verify this shop/,
  );
  expect(screen.queryByText("Checking shop…")).not.toBeOnTheScreen();
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByText(product.name)).toBeVisible();
  expect(posts).toHaveLength(0);
});

it("reprices a version conflict, keeping the quantities for a new explicit confirmation", async () => {
  await review();
  latest = { ...product, version: 3, sellingPrice: "19.75" };
  submit.mockReturnValueOnce(
    response({ error: "Product changed", current: latest }, 409),
  );
  await press("Place order");
  expect(await screen.findByText(/A product changed/)).toBeOnTheScreen();
  expect(screen.getByText("₹19.75 each")).toBeOnTheScreen();
  expect(posts).toHaveLength(1);
  expect(router.replace).not.toHaveBeenCalled();
  await press("Confirm updated order");
  expect(posts[1].items[0].expectedProductVersion).toBe(3);
  expect(router.replace).toHaveBeenCalledTimes(1);
});

it("restores only unsent item IDs and quantities, allows discard and clears account state", async () => {
  await review();
  const draftPath = `document/order-entry/${shopAdmin.tenantId}.${shopAdmin.id}/items.json`;
  expect([...mockFiles]).toEqual([
    [draftPath, JSON.stringify([{ ...items[0], quantity: 1 }])],
  ]);
  await screen.unmount();
  await useAuthStore.getState().hydrate();
  await open();
  expect(screen.getByText(/Unsent draft/)).toBeOnTheScreen();
  expect(posts).toHaveLength(0);
  await press("Discard draft");
  await press("Discard draft");
  expect(mockFiles.size).toBe(0);
  await screen.unmount();
  updateOrderDraft(shopAdmin, { items });
  api.mockResolvedValueOnce(response({ ...shopAdmin, id: orderId }));
  await useAuthStore.getState().hydrate();
  expect(mockFiles.size).toBe(0);
  expect(useOrderDraft.getState().items).toEqual([]);
  await useAuthStore.getState().hydrate();
  updateOrderDraft(shopAdmin, { items });
  await useAuthStore.getState().logout();
  expect(mockFiles.size).toBe(0);
});

it("checks a lost acknowledgement by ID across a restart without posting twice", async () => {
  await review();
  submit.mockRejectedValueOnce(new TypeError("lost response"));
  await press("Place order");
  await screen.findByText("Submission unconfirmed");
  const submissionId = posts[0].submissionId;
  expect([...mockFiles.values()]).toContain(submissionId);
  await screen.unmount();
  await useAuthStore.getState().hydrate();
  await open();
  lookup.mockReturnValue(response({ submissionId, orderId }));
  await press("Check submission");
  expect(lookup).toHaveBeenCalledWith(
    "/api/orders/submissions/" + submissionId,
  );
  expect(posts).toHaveLength(1);
  expect(mockFiles.size).toBe(0);
  expect(router.replace).toHaveBeenCalledWith({
    pathname: "/(admin)/orders/[id]",
    params: { id: orderId },
  });
});

it("never replays on reconnect and keeps the same ID after a missing receipt", async () => {
  await review();
  submit.mockRejectedValueOnce(new Error("response lost"));
  await press("Place order");
  await act(async () => onlineManager.setOnline(false));
  expect(button("Check submission")).toBeDisabled();
  await act(async () => onlineManager.setOnline(true));
  expect(posts).toHaveLength(1);
  const submissionId = posts[0].submissionId;
  lookup.mockReturnValue(response({ submissionId, orderId: null }));
  await press("Check submission");
  expect(posts).toHaveLength(1);
  await press("Review order");
  await press("Place order");
  expect(posts[1]).toEqual(posts[0]);
});

it("keeps a private draft through offline hydration and requires a live session to open it", async () => {
  updateOrderDraft(shopAdmin, { items });
  api.mockRejectedValueOnce(new Error("Offline"));
  await useAuthStore.getState().hydrate();
  expect(useAuthStore.getState().status).toBe("offline");
  expect(mockFiles.size).toBe(1);
  await open(store.id);
  expect(
    screen.queryByRole("button", { name: "Review order" }),
  ).not.toBeOnTheScreen();
  await screen.unmount();
  await useAuthStore.getState().hydrate();
  expect(useOrderDraft.getState().items).toEqual(items);
  expect(previews).toHaveLength(0);
  expect(posts).toHaveLength(0);
});

it("allows explicit removal of an unavailable draft item before placing an in-person order", async () => {
  const unavailable = "cf23ae02-b9ee-4435-8e6a-21b957d0f1bf";
  updateOrderDraft(shopAdmin, {
    items: [...items, { productId: unavailable, quantity: 1 }],
  });
  await open(store.id);
  await press("In person");
  await screen.findByText(product.name);
  api.mockResolvedValueOnce(
    response(
      { error: "Product unavailable", current: { productId: unavailable } },
      400,
    ),
  );
  await press("Review order");
  expect(button("Review order")).toBeDisabled();
  await press("Remove unavailable product");
  expect(useOrderDraft.getState().items).toEqual(items);
  await press("Review order");
  await press("Place order");
  expect(posts[0]).toEqual({
    shopId: store.id,
    intakeMethod: "in_person",
    submissionId: expect.any(String),
    items: [{ ...items[0], expectedProductVersion: product.version }],
  });
});

it.each(["accepted", "rejected", "status"])(
  "preserves a newer draft and its marker after a late %s response",
  async (outcome) => {
    let release!: (response: Response) => void;
    const delayed = new Promise<Response>((resolve) => {
      release = resolve;
    });
    if (outcome === "status") {
      updateOrderDraft(shopAdmin, { items, submissionId: bakery.id });
      lookup.mockReturnValueOnce(delayed);
      await open();
      await press("Check submission");
      expect(lookup).toHaveBeenCalledTimes(1);
    } else {
      await review();
      submit.mockReturnValueOnce(delayed);
      await press("Place order");
      expect(posts).toHaveLength(1);
    }
    await screen.unmount();
    const next = {
      items: [{ productId: product.id, quantity: 6 }],
      submissionId: store.id,
    };
    updateOrderDraft(shopAdmin, next);
    const saved = [...mockFiles];
    await act(async () => {
      if (outcome === "accepted") release(accepted(posts[0]));
      if (outcome === "rejected")
        release(response({ error: "Shop unavailable" }, 409));
      if (outcome === "status")
        release(response({ submissionId: bakery.id, orderId }));
    });
    expect(useOrderDraft.getState()).toMatchObject(next);
    expect([...mockFiles]).toEqual(saved);
    expect(router.replace).not.toHaveBeenCalled();
  },
);

it("uses Android Back to dismiss discard, step through review and selection, and block exit while submitting", async () => {
  jest.replaceProperty(Platform, "OS", "android");
  const listeners = jest.spyOn(BackHandler, "addEventListener");
  const back = async () => {
    const handle = listeners.mock.calls.at(-1)![1];
    await act(async () => {
      expect(handle()).toBe(true);
    });
  };
  await review();
  await press("Discard draft");
  await back();
  expect(button("Place order")).toBeEnabled();
  await back();
  expect(
    await screen.findByRole("button", { name: "Review order" }),
  ).toBeEnabled();
  await back();
  expect(await screen.findByText(/Unsent draft/)).toBeOnTheScreen();
  await press(/^Select Shree/);
  await press("Review order");
  let release!: (response: Response) => void;
  submit.mockReturnValueOnce(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  await press("Place order");
  await back();
  expect(button("Place order")).toBeDisabled();
  expect(router.back).not.toHaveBeenCalled();
  await act(async () => release(accepted(posts[0])));
  expect(router.replace).toHaveBeenCalledTimes(1);
});
