import { render, screen, userEvent } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import type { Product, OrderListItem } from "@sales-app/shared";
import ProductCatalogScreen from "../../../app/(admin)/products";
import ProductDetailScreen from "../../../app/(admin)/products/[id]";
import OrdersScreen from "../../../app/(admin)/orders";
import { ProductForm } from "../../features/products/ProductForm";
import { MetricsGrid } from "../../features/dashboard/metrics-grid";
import { useAuthStore } from "../../stores/authStore";
import { readProductSnapshot } from "../../lib/firebaseReads";

jest.mock("expo-router", () => ({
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
const pagination = { currentPage: 1, totalPages: 1, limit: 10, totalCount: 1 };
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, gcTime: Infinity },
    mutations: { gcTime: Infinity },
  },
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
  queryClient.clear();
  fetchMock.mockReset();
  jest.restoreAllMocks();
  globalThis.fetch = originalFetch;
});

it("keeps the draft and field errors until a valid product receipt arrives", async () => {
  const user = userEvent.setup();
  const saved = jest.fn();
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
      body: JSON.stringify({ name: "Soap", sellingPrice: "25.50" }),
    }),
  );
  await user.press(submit);
  expect(await screen.findByText("Invalid server response.")).toBeOnTheScreen();
  expect(saved).not.toHaveBeenCalled();
  await user.press(submit);
  expect(saved).toHaveBeenCalledWith(product);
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
      body: JSON.stringify({
        name: product.name,
        sellingPrice: "29.00",
        expectedVersion: 3,
      }),
    }),
  );
  await user.press(screen.getByRole("button", { name: "Cancel" }));
  await user.press(screen.getByRole("button", { name: "Discard Changes" }));
  expect(await screen.findByText("₹26.00")).toBeOnTheScreen();
});

it("uses the server’s pagination and resets to page one on a new product search", async () => {
  const user = userEvent.setup();
  respond({
    products: [product],
    pagination: { ...pagination, totalPages: 2, totalCount: 11 },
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
    "https://api.test/api/products?page=2&limit=10",
    expect.anything(),
  );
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
  respond({ ...metrics, totalRevenue: "9007199254740993.01" });
  await render(<MetricsGrid />, { wrapper: Wrapper });
  await user.press(await screen.findByRole("button", { name: "Retry" }));
  expect(await screen.findByText("₹9007199254740993.01")).toBeOnTheScreen();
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
