import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  userEvent,
  waitFor,
} from "@testing-library/react-native";
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { Share } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import {
  createProductCommandSchema,
  productTransitionSchemas,
  updateProductCommandSchema,
  type Product,
  type OrderListItem,
} from "@sales-app/shared";
import ProductCatalogScreen from "../../../app/(admin)/products";
import ProductDetailScreen from "../../../app/(admin)/products/[id]";
import OrdersScreen from "../../../app/(admin)/orders";
import { ProductForm } from "../../features/products/ProductForm";
import {
  useSaveProduct,
  usePrefetchProduct,
} from "../../hooks/queries/useProduct";
import { queryClient } from "../../lib/queryClient";
import DashboardScreen from "../../../app/(admin)/dashboard";
import { useAuthStore } from "../../stores/authStore";
import { useOrders } from "../../hooks/queries/useOrders";
import { readProductSnapshot } from "../../lib/firebaseReads";
import { ApiError } from "../../lib/apiClient";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), setParams: jest.fn() },
  useIsFocused: () => true,
  Stack: { Screen: () => null },
  useNavigation: () => ({ addListener: () => jest.fn() }),
  useLocalSearchParams: jest.fn(),
}));
jest.mock("../../lib/constants", () => ({ API_BASE_URL: "https://api.test" }));
const admin = {
  id: "3ec8640c-47cd-41c6-a41c-12ff33957ef7",
  tenantId: "2b979693-ec82-481d-af75-1882b7c070c8",
  tenantName: "Soap Co",
  username: "admin",
  email: "admin@example.test",
  phone: null,
  role: "admin",
  status: "active",
  createdAt: "2026-12-01T12:00:00.000Z",
};
const product: Product = {
  id: "a9b9a7dd-4393-4d39-aaea-d0de33b6778e",
  tenantId: admin.tenantId,
  name: "Soap",
  sellingPrice: "25.50",
  version: 3,
  createdAt: admin.createdAt,
  updatedAt: admin.createdAt,
  createdByUserId: admin.id,
  updatedByUserId: admin.id,
  archivedAt: null,
  archivedByUserId: null,
};
const cursor = "c".repeat(80);
const archived: Product = {
  ...product,
  version: product.version + 1,
  archivedAt: admin.createdAt,
  archivedByUserId: admin.id,
};
const button = (name: string) => screen.getByRole("button", { name });
const pagination = {
  nextCursor: null,
  currentPage: 1,
  totalPages: 1,
  limit: 10,
  totalCount: 1,
};
// Keep the app's cache and auth cleanup, without real five-minute test timers.
const defaults = queryClient.getDefaultOptions();
queryClient.setDefaultOptions({
  queries: { ...defaults.queries, gcTime: Infinity },
  mutations: { ...defaults.mutations, gcTime: Infinity },
});
const fetchMock = jest.fn();
const originalFetch = globalThis.fetch;
function respond(body: unknown, status = 200) {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), { status }),
  );
}
function Wrapper({ children }: React.PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(async () => {
  globalThis.fetch = fetchMock;
  respond(admin);
  await useAuthStore.getState().hydrate();
  fetchMock.mockClear();
});
afterEach(() => {
  jest.clearAllMocks();
  queryClient.clear();
  onlineManager.setOnline(true);
  jest.mocked(readProductSnapshot).mockReset();
  fetchMock.mockReset();
  jest.useRealTimers();
  jest.restoreAllMocks();
  globalThis.fetch = originalFetch;
});

it("resets the cursor for catalog sorting and includes archived records only on request", async () => {
  const user = userEvent.setup();
  respond({
    products: [product],
    pagination: {
      ...pagination,
      totalPages: 2,
      totalCount: 11,
      nextCursor: cursor,
    },
  });
  respond({
    products: [product],
    pagination: {
      ...pagination,
      totalPages: 2,
      totalCount: 11,
      currentPage: 2,
    },
  });
  respond({ products: [product], pagination });
  respond({ products: [archived], pagination });
  await render(<ProductCatalogScreen />, { wrapper: Wrapper });
  await user.press(await screen.findByRole("button", { name: "Next" }));
  expect(await screen.findByText("Page 2 of 2")).toBeOnTheScreen();
  await user.press(button("Filter and sort options"));
  expect(screen.queryByText("Filter by approval")).not.toBeOnTheScreen();
  await user.press(button("Sort by Name (Z-A)"));
  expect(fetchMock.mock.calls[2][0]).toContain(
    "?page=1&limit=10&sort=name_desc",
  );
  await user.press(button("Include archived"));
  await user.press(button("Apply filters"));
  const row = await screen.findByRole("button", {
    name: "Soap, ₹25.50, Archived",
  });
  expect(fetchMock.mock.calls[3][0]).toContain(
    "?page=1&limit=10&sort=name_desc&includeArchived=true",
  );
  await user.press(row);
  expect(readProductSnapshot).not.toHaveBeenCalled();
  expect(router.push).toHaveBeenCalledWith({
    pathname: "/(admin)/products/[id]",
    params: { id: product.id, archived: "true" },
  });
});

it("retries an uncertain archive once with the same receipt and invalidates every catalog page", async () => {
  const user = userEvent.setup();
  const scope = [admin.tenantId, admin.id, "products"];
  const keys = [
    [...scope, { page: 1 }],
    [...scope, { cursor, includeArchived: "true" }],
  ];
  keys.forEach((key) =>
    queryClient.setQueryData(key, { products: [product], pagination }),
  );
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: product.id });
  jest
    .mocked(readProductSnapshot)
    .mockResolvedValueOnce({ id: product.id, data: () => product });
  fetchMock.mockRejectedValueOnce(new Error("response lost"));
  respond(archived);
  await render(<ProductDetailScreen />, { wrapper: Wrapper });
  await user.press(
    await screen.findByRole("button", { name: "Archive product" }),
  );
  await user.press(button("Cancel"));
  expect(fetchMock).not.toHaveBeenCalled();
  await user.press(button("Archive product"));
  await user.press(button("Confirm archive"));
  expect(await screen.findByText(/Couldn’t confirm/)).toBeOnTheScreen();
  expect(router.setParams).not.toHaveBeenCalled();
  jest
    .mocked(readProductSnapshot)
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce({ id: product.id, data: () => product });
  await act(() =>
    queryClient.invalidateQueries({ queryKey: [...scope, product.id] }),
  );
  expect(
    await screen.findByText(/Couldn’t refresh this product/),
  ).toBeVisible();
  expect(button("Confirm archive")).toBeDisabled();
  await user.press(button("Retry"));
  await waitFor(() => expect(button("Confirm archive")).toBeEnabled());
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await user.press(button("Confirm archive"));
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1][0]).toBe(
    `https://api.test/api/products/${product.id}/archive`,
  );
  const first = productTransitionSchemas.archive.parse(
    JSON.parse(fetchMock.mock.calls[0][1].body),
  );
  expect(first.expectedVersion).toBe(product.version);
  expect(fetchMock.mock.calls[1][1].method).toBe("POST");
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual(first);
  expect(router.setParams).toHaveBeenCalledWith({ archived: "true" });
  expect(queryClient.getQueryData([...scope, product.id])).toBeNull();
  expect(queryClient.getQueryData([...scope, product.id, "archived"])).toEqual(
    archived,
  );
  keys.forEach((key) =>
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true),
  );
});

it("reads the Admin archive over HTTP and keeps a name conflict archived through retry", async () => {
  const user = userEvent.setup();
  const id = archived.id;
  const key = [admin.tenantId, admin.id, "products", id];
  const restored = { ...product, version: archived.version + 1 };
  jest.mocked(useLocalSearchParams).mockReturnValue({ id, archived: "true" });
  respond(archived);
  respond({ error: "An active product already uses this name" }, 409);
  respond(restored);
  await render(<ProductDetailScreen />, { wrapper: Wrapper });
  await user.press(
    await screen.findByRole("button", { name: "Restore product" }),
  );
  expect(fetchMock.mock.calls[0][0]).toBe(
    `https://api.test/api/products/${id}`,
  );
  expect(
    screen.queryByRole("button", { name: "Edit Product" }),
  ).not.toBeOnTheScreen();
  await user.press(button("Confirm restore"));
  expect(
    await screen.findByText("An active product already uses this name"),
  ).toBeOnTheScreen();
  expect(queryClient.getQueryData([...key, "archived"])).toEqual(archived);
  expect(router.setParams).not.toHaveBeenCalled();
  await user.press(button("Confirm restore"));
  expect(fetchMock.mock.calls[2][0]).toBe(
    `https://api.test/api/products/${id}/restore`,
  );
  expect(
    productTransitionSchemas.restore.parse(
      JSON.parse(fetchMock.mock.calls[2][1].body),
    ),
  ).toEqual({
    expectedVersion: archived.version,
    submissionId: expect.any(String),
  });
  expect(readProductSnapshot).not.toHaveBeenCalled();
  expect(queryClient.getQueryData(key)).toEqual(restored);
  expect(queryClient.getQueryData([...key, "archived"])).toBeUndefined();
  expect(router.setParams).toHaveBeenCalledWith({ archived: undefined });
});

it("rejects a changed archive confirmation and asks the Admin to review the new price", async () => {
  const user = userEvent.setup();
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: product.id });
  jest
    .mocked(readProductSnapshot)
    .mockResolvedValueOnce({ id: product.id, data: () => product });
  respond(
    {
      error: "Product has changed",
      current: { ...product, sellingPrice: "29.00", version: 4 },
    },
    409,
  );
  await render(<ProductDetailScreen />, { wrapper: Wrapper });
  await user.press(
    await screen.findByRole("button", { name: "Archive product" }),
  );
  await user.press(button("Confirm archive"));
  expect(await screen.findByText(/Check the latest details/)).toBeOnTheScreen();
  expect(screen.getByText("₹29.00")).toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Confirm archive" }),
  ).not.toBeOnTheScreen();
});

it("coalesces rapid saves, starts a fresh command after acknowledgement and never queues writes", async () => {
  jest.useFakeTimers();
  const { result } = await renderHook(() => useSaveProduct(), {
    wrapper: Wrapper,
  });
  const values = { name: product.name, sellingPrice: product.sellingPrice };
  const save = () => result.current.mutateAsync(values);
  respond(product, 201);
  await act(async () => {
    expect(await Promise.all([save(), save()])).toEqual([product, product]);
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  onlineManager.setOnline(false);
  await act(async () => {
    await expect(save()).rejects.toThrow(/connection/i);
  });
  onlineManager.setOnline(true);
  await queryClient.resumePausedMutations();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  respond(product, 201);
  await act(async () => {
    await save();
  });
  const ids = fetchMock.mock.calls.map(
    ([, config]) =>
      createProductCommandSchema.parse(JSON.parse(config.body)).submissionId,
  );
  expect(new Set(ids).size).toBe(2);
  await act(() => jest.runOnlyPendingTimersAsync());
});

it("keeps the draft and field errors until a valid product receipt arrives", async () => {
  const user = userEvent.setup();
  const saved = jest.fn();
  const listKey = [
    admin.tenantId,
    admin.id,
    "products",
    { page: 1, search: "" },
  ];
  const unrelated = [admin.tenantId, admin.id, "shops", { page: 1 }];
  queryClient.setQueryData(listKey, { products: [], pagination });
  queryClient.setQueryData(unrelated, { shops: [], pagination });
  respond(
    {
      error: "Invalid product",
      fields: { name: ["Use a different product name"] },
    },
    400,
  );
  respond({ id: product.id, name: product.name }, 201);
  respond(product, 201);
  await render(<ProductForm onSaved={saved} onCancel={jest.fn()} />, {
    wrapper: Wrapper,
  });

  const name = screen.getByLabelText("Product name");
  const price = screen.getByLabelText("Selling price (INR)");
  const submit = screen.getByRole("button", { name: "Add Product" });
  await user.type(price, "0");
  await user.press(submit);
  expect(screen.getByText("Enter a product name")).toBeOnTheScreen();
  expect(screen.getByText("Enter a positive amount")).toBeOnTheScreen();
  expect(fetchMock).not.toHaveBeenCalled();

  await user.type(name, " Soap ");
  await user.clear(price);
  await user.type(price, "25.5");
  await user.press(submit);
  expect(
    await screen.findByText("Use a different product name"),
  ).toBeOnTheScreen();
  expect(price).toHaveDisplayValue("25.5");
  expect(fetchMock).toHaveBeenCalledWith(
    "https://api.test/api/products",
    expect.objectContaining({
      method: "POST",
    }),
  );
  const first = createProductCommandSchema.parse(
    JSON.parse(fetchMock.mock.calls[0][1].body),
  );
  expect(first).toMatchObject({ name: "Soap", sellingPrice: "25.50" });
  await user.press(submit);
  expect(
    await screen.findByText(/Couldn’t confirm the result/),
  ).toBeOnTheScreen();
  expect(saved).not.toHaveBeenCalled();
  await user.press(submit);
  expect(saved).toHaveBeenCalledWith(product);
  expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(unrelated)?.isInvalidated).toBe(false);
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual(first);
  expect(
    queryClient.getQueryData([
      admin.tenantId,
      admin.id,
      "products",
      product.id,
    ]),
  ).toEqual(product);
});

it("sends the original version, preserves edits on conflict and refreshes the detail", async () => {
  const user = userEvent.setup();
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: product.id });
  const current = { ...product, version: 4, sellingPrice: "26.00" };
  jest
    .mocked(readProductSnapshot)
    .mockResolvedValueOnce({ id: product.id, data: () => product })
    .mockResolvedValueOnce({ id: product.id, data: () => current });
  respond({ error: "Product changed", current }, 409);
  await render(<ProductDetailScreen />, { wrapper: Wrapper });
  await user.press(await screen.findByRole("button", { name: "Edit Product" }));
  const price = screen.getByLabelText("Selling price (INR)");
  await user.clear(price);
  await user.type(price, "29");
  await user.press(screen.getByRole("button", { name: "Save Changes" }));
  expect(
    await screen.findByText(/Discard your edits to review the latest version/),
  ).toBeOnTheScreen();
  expect(price).toHaveDisplayValue("29");
  expect(fetchMock).toHaveBeenCalledWith(
    `https://api.test/api/products/${product.id}`,
    expect.objectContaining({
      method: "PATCH",
      body: expect.any(String),
    }),
  );
  expect(
    updateProductCommandSchema.parse(
      JSON.parse(fetchMock.mock.calls[0][1].body),
    ),
  ).toMatchObject({
    name: product.name,
    sellingPrice: "29.00",
    expectedVersion: 3,
  });
  await user.press(screen.getByRole("button", { name: "Cancel" }));
  await user.press(screen.getByRole("button", { name: "Discard Changes" }));
  expect(await screen.findByText("₹26.00")).toBeOnTheScreen();
});

it("uses the server’s pagination and resets to page one on a new product search", async () => {
  const user = userEvent.setup();
  respond({
    products: [product],
    pagination: {
      ...pagination,
      totalPages: 2,
      totalCount: 11,
      nextCursor: cursor,
    },
  });
  respond({
    products: [{ ...product, name: "Soap XL" }],
    pagination: {
      ...pagination,
      currentPage: 2,
      totalPages: 2,
      totalCount: 11,
    },
  });
  respond({
    products: [],
    pagination: { ...pagination, totalCount: 0, totalPages: 0 },
  });
  await render(<ProductCatalogScreen />, { wrapper: Wrapper });
  expect(
    await screen.findByRole("button", { name: "Soap, ₹25.50" }),
  ).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("Soap XL")).toBeOnTheScreen();
  expect(fetchMock).toHaveBeenLastCalledWith(
    `https://api.test/api/products?cursor=${cursor}&limit=10`,
    expect.anything(),
  );
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  await user.press(screen.getByRole("button", { name: "Previous" }));
  expect(await screen.findByText("Soap")).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("Soap XL")).toBeOnTheScreen();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await user.type(screen.getByLabelText("Search products by name"), "A&B");
  expect(
    await screen.findByText("No products start with that name."),
  ).toBeOnTheScreen();
  expect(fetchMock).toHaveBeenLastCalledWith(
    "https://api.test/api/products?page=1&limit=10&search=A%26B",
    expect.anything(),
  );
});

it("rejects numeric dashboard revenue and displays the exact retry result", async () => {
  const user = userEvent.setup();
  const metrics = { activeSalesmen: 4, pendingApprovals: 3, totalVisits: 50 };
  respond({ ...metrics, totalRevenue: 125.2 });
  respond({ orders: [], pagination });
  respond({ visits: [], pagination });
  respond({ ...metrics, totalRevenue: "9007199254740993.01" });
  await render(<DashboardScreen />, { wrapper: Wrapper });
  await user.press(await screen.findByRole("button", { name: "Retry" }));
  expect(
    await screen.findByText("₹9,00,71,99,25,47,40,993.01"),
  ).toBeOnTheScreen();
  expect(screen.getByText("50")).toBeOnTheScreen();
});

it("rejects order lists containing a private link before rendering any rows", async () => {
  const user = userEvent.setup();
  const order: OrderListItem = {
    id: "adacf5f9-a484-4955-999b-7cf48ad14b64",
    shopName: "Corner Shop",
    shopId: "5cf75d60-7a0a-4e8e-82a7-7124f8b2aa34",
    createdAt: admin.createdAt,
    updatedAt: admin.createdAt,
    cancellationWindowExpiresAt: "2026-12-02T12:00:00.000Z",
    createdByUserId: admin.id,
    version: 1,
    intakeMethod: "phone",
    fulfilmentStage: "not_started",
    activeHolds: [],
    cancellationRequest: null,
    visitId: null,
    totalAmount: "25.50",
    paidAmount: "0.00",
    outstandingAmount: "25.50",
    paymentStatus: "unpaid",
    cancelledAt: null,
    refundStatus: null,
    refundedAmount: "0.00",
    refundDue: "0.00",
  };
  respond({
    orders: [{ ...order, shareUrl: "https://example.test/private" }],
    pagination,
  });
  respond({ orders: [order], pagination });
  await render(<OrdersScreen />, { wrapper: Wrapper });
  const retry = await screen.findByRole("button", { name: "Retry" });
  expect(screen.queryByText(order.shopName)).not.toBeOnTheScreen();
  await user.press(retry);
  expect(await screen.findByText(order.shopName)).toBeOnTheScreen();
  expect(screen.getByText("₹25.50")).toBeOnTheScreen();
});

it("warms only the selected Product and reuses that SDK read on navigation", async () => {
  respond({
    products: [product, { ...product, id: admin.id, name: "Soap XL" }],
    pagination,
  });
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: product.id });
  jest
    .mocked(readProductSnapshot)
    .mockResolvedValueOnce({ id: product.id, data: () => product });
  await render(<ProductCatalogScreen />, { wrapper: Wrapper });
  const row = await screen.findByRole("button", { name: "Soap, ₹25.50" });
  expect(readProductSnapshot).not.toHaveBeenCalled();
  await fireEvent(row, "pressIn");
  expect(readProductSnapshot).toHaveBeenCalledWith(admin, product.id);
  await screen.rerender(<ProductDetailScreen />);
  expect(await screen.findByText("₹25.50")).toBeOnTheScreen();
  expect(readProductSnapshot).toHaveBeenCalledTimes(1);
});

it("skips offline and foreign products, limits concurrent prefetch, and discards a late result after account change", async () => {
  let release!: () => void;
  jest.mocked(readProductSnapshot).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve({ id: product.id, data: () => product });
      }),
  );
  const hook = await renderHook(usePrefetchProduct, { wrapper: Wrapper });
  const prefetch = hook.result.current;
  onlineManager.setOnline(false);
  prefetch(product);
  onlineManager.setOnline(true);
  prefetch({ ...product, tenantId: admin.id });
  expect(readProductSnapshot).not.toHaveBeenCalled();
  prefetch(product);
  prefetch({ ...product, id: admin.id });
  expect(readProductSnapshot).toHaveBeenCalledTimes(1);
  await hook.unmount();
  respond({ ...admin, id: product.id, tenantId: admin.id });
  await useAuthStore.getState().login("google");
  release();
  prefetch(product);
  expect(readProductSnapshot).toHaveBeenCalledTimes(1);
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
});

it("keeps an old catalog on a network error and refreshes it on retry", async () => {
  const user = userEvent.setup();
  queryClient.setQueryData(
    [admin.tenantId, admin.id, "products", { page: 1, search: "" }],
    { products: [product], pagination },
    { updatedAt: Date.now() - 61_000 },
  );
  fetchMock.mockRejectedValueOnce(new TypeError("Offline"));
  respond({ products: [{ ...product, name: "Soap XL" }], pagination });
  await render(<ProductCatalogScreen />, { wrapper: Wrapper });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Showing saved products/,
  );
  expect(screen.getByText("Soap")).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Soap XL")).toBeOnTheScreen();
  expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
});

it.each([
  {
    resource: "products",
    Screen: ProductCatalogScreen,
    empty: /No active products/,
  },
  { resource: "orders", Screen: OrdersScreen, empty: /No orders yet/ },
])(
  "hides cached zero counts and empty results for $resource after a failed refresh",
  async ({ resource, Screen, empty }) => {
    const page = {
      [resource]: [],
      pagination: { ...pagination, totalCount: 0, totalPages: 0 },
    };
    const queryKey = [admin.tenantId, admin.id, resource];
    respond(page);
    respond({ error: "Try again in a moment." }, 503);
    respond(page);
    await render(<Screen />, { wrapper: Wrapper });
    expect(await screen.findByText(empty)).toBeVisible();
    await act(() => queryClient.invalidateQueries({ queryKey }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Try again in a moment.",
    );
    expect(screen.queryByText(empty)).not.toBeOnTheScreen();
    expect(screen.queryByText(`0 ${resource}`)).not.toBeOnTheScreen();
    await userEvent.setup().press(button("Retry"));
    expect(await screen.findByText(empty)).toBeVisible();
    expect(screen.getByText(`0 ${resource}`)).toBeVisible();
    await act(() => onlineManager.setOnline(false));
    expect(screen.queryByText(empty)).not.toBeOnTheScreen();
    expect(screen.queryByText(`0 ${resource}`)).not.toBeOnTheScreen();
  },
);

it("shows no false loading or empty catalog while offline and hides cached pages on denial", async () => {
  const queryKey = [admin.tenantId, admin.id, "products"];
  onlineManager.setOnline(false);
  await render(<ProductCatalogScreen />, { wrapper: Wrapper });
  expect(screen.getByRole("alert")).toHaveTextContent(
    /Reconnect to load the catalog/,
  );
  expect(screen.queryByLabelText("Loading products")).not.toBeOnTheScreen();
  expect(screen.queryByText(/No active products/)).not.toBeOnTheScreen();
  expect(fetchMock).not.toHaveBeenCalled();
  let resolve!: (result: Response) => void;
  fetchMock.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByLabelText("Loading products")).toBeVisible();
  await act(() =>
    resolve(new Response(JSON.stringify({ products: [product], pagination }))),
  );
  const first = await screen.findByRole("button", { name: "Soap, ₹25.50" });
  await act(() => onlineManager.setOnline(false));
  expect(screen.getByRole("alert")).toHaveTextContent(/Showing saved products/);
  expect(first).toBeVisible();
  await act(() => queryClient.invalidateQueries({ queryKey }));
  respond({ error: "Forbidden" }, 403);
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByText("Access denied")).toBeVisible();
  expect(screen.queryByText(product.name)).not.toBeOnTheScreen();
  expect(queryClient.getQueriesData({ queryKey })).toHaveLength(0);
});

it("prevents repeat taps while opening product sharing, then lets the user retry", async () => {
  const user = userEvent.setup();
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: product.id });
  jest
    .mocked(readProductSnapshot)
    .mockResolvedValueOnce({ id: product.id, data: () => product });
  let reject!: () => void;
  const share = jest
    .spyOn(Share, "share")
    .mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = () => fail(new Error("Private native diagnostic"));
      }),
    )
    .mockResolvedValueOnce({ action: Share.sharedAction });
  await render(<ProductDetailScreen />, { wrapper: Wrapper });
  await user.press(
    await screen.findByRole("button", { name: "Share Product" }),
  );
  expect(button("Share Product")).toBeBusy();
  expect(button("Share Product")).toBeDisabled();
  await act(reject);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Couldn’t share this product/,
  );
  await user.press(button("Share Product"));
  expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  expect(share).toHaveBeenCalledTimes(2);
});

it("preserves status, date and search filters when continuing Orders by cursor", async () => {
  respond({ orders: [], pagination });
  const hook = await renderHook(
    () =>
      useOrders({
        cursor,
        limit: 5,
        status: "pending_collection",
        from: "2026-12-01T00:00:00Z",
        until: "2026-12-02T00:00:00Z",
        search: " A&B ",
      }).isSuccess,
    { wrapper: Wrapper },
  );
  await waitFor(() => expect(hook.result.current).toBe(true));
  const query = new URL(fetchMock.mock.calls[0][0]).searchParams;
  expect(Object.fromEntries(query.entries())).toEqual({
    cursor,
    limit: "5",
    status: "pending_collection",
    from: "2026-12-01T00:00:00.000Z",
    until: "2026-12-02T00:00:00.000Z",
    search: "A&B",
  });
});

it("removes cached Product details and actions after a confirmed denial", async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: product.id });
  const key = [admin.tenantId, admin.id, "products", product.id];
  queryClient.setQueryData(key, product, { updatedAt: Date.now() - 61_000 });
  jest.mocked(readProductSnapshot).mockResolvedValueOnce(null);
  await render(<ProductDetailScreen />, { wrapper: Wrapper });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This product is no longer available.",
  );
  expect(screen.queryByText(product.name)).not.toBeOnTheScreen();
  expect(
    screen.queryByRole("button", { name: "Edit Product" }),
  ).not.toBeOnTheScreen();
  expect(queryClient.getQueryData(key)).toBeNull();
});

it("keeps a full page of saved products through a failed Next, Back and pull to refresh", async () => {
  const user = userEvent.setup();
  const products = Array.from({ length: 10 }, (_, index) => ({
    ...product,
    id: `${product.id.slice(0, -1)}${index}`,
    name: `Soap ${index}`,
  }));
  respond({
    products,
    pagination: {
      ...pagination,
      totalPages: 2,
      totalCount: 11,
      nextCursor: cursor,
    },
  });
  fetchMock.mockRejectedValue(new TypeError("Offline"));
  await render(<ProductCatalogScreen />, { wrapper: Wrapper });
  await user.press(await screen.findByRole("button", { name: "Next" }));
  await user.press(
    await screen.findByRole("button", { name: "Back to results" }),
  );
  const first = await screen.findByRole("button", { name: "Soap 0, ₹25.50" });
  expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await fireEvent(first, "refresh");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Showing saved products/,
  );
  for (const item of products) {
    expect(
      screen.getByRole("button", { name: `${item.name}, ₹25.50` }),
    ).toBeVisible();
  }
  expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
});

it("retains edits through a temporary outage but closes the form when access is denied", async () => {
  const user = userEvent.setup();
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: product.id });
  const key = [admin.tenantId, admin.id, "products", product.id];
  queryClient.setQueryData(key, product);
  jest
    .mocked(readProductSnapshot)
    .mockRejectedValueOnce(new Error("Offline"))
    .mockRejectedValueOnce(new ApiError(403, { error: "Access denied" }))
    .mockResolvedValueOnce({ id: product.id, data: () => product });
  await render(<ProductDetailScreen />, { wrapper: Wrapper });
  await user.press(screen.getByRole("button", { name: "Edit Product" }));
  await user.type(screen.getByLabelText("Product name"), " XL");
  await act(() => queryClient.invalidateQueries({ queryKey: key }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Couldn’t refresh this product/,
  );
  expect(screen.getByLabelText("Product name")).toHaveDisplayValue("Soap XL");
  await user.press(button("Retry"));
  expect(
    await screen.findByText("This product is no longer available."),
  ).toBeVisible();
  expect(screen.queryByLabelText("Product name")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Retry" }));
  expect(
    await screen.findByRole("button", { name: "Edit Product" }),
  ).toBeOnTheScreen();
});
