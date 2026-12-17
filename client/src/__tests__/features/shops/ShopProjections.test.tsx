import { render, screen, userEvent } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AllShopsScreen from "../../../../app/(admin)/shops/index";
import ShopDetailScreen from "../../../../app/(admin)/shops/[id]";
import { RecentVisitsList } from "../../../features/dashboard/recent-visits-list";
import { store, bakery } from "../../../test/shop-fixtures";

jest.mock("../../../lib/constants", () => ({
  API_BASE_URL: "https://api.test",
}));
jest.mock("../../../stores/authStore", () => ({
  withSession: (send: () => Promise<unknown>) => send(),
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({
      user: { role: "admin", id: "admin", tenantId: "business" },
    }),
}));
jest.mock("expo-router", () => ({
  useIsFocused: () => true,
  useLocalSearchParams: () => ({ id: "4939da4d-19eb-45c1-be3a-fdb311874194" }),
  useNavigation: () => ({ addListener: () => jest.fn() }),
  Stack: { Screen: () => null },
}));
jest.mock("../../../features/shops/maps", () =>
  jest.requireActual("../../../features/shops/maps.web"),
);

const fetchMock = jest.fn();
const originalFetch = globalThis.fetch;
const response = (data: unknown) => new Response(JSON.stringify(data));
const pagination = {
  nextCursor: null,
  currentPage: 1,
  totalCount: 1,
  totalPages: 1,
  limit: 5,
};

beforeEach(() => {
  globalThis.fetch = async (input, init) =>
    String(input).endsWith("/api/dashboard/metrics")
      ? response({
          totalRevenue: "0.00",
          activeSalesmen: 1,
          pendingApprovals: 3,
          totalVisits: 0,
        })
      : fetchMock(input, init);
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  fetchMock.mockReset();
});

async function renderScreen(element: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  await render(
    <QueryClientProvider client={client}>{element}</QueryClientProvider>,
  );
  return client;
}

it("consumes paged shop lists and hides embedded map controls for web", async () => {
  const user = userEvent.setup();
  const cursor = "s".repeat(80);
  const page = {
    nextCursor: cursor,
    currentPage: 1,
    totalCount: 11,
    totalPages: 2,
    limit: 10,
  };
  fetchMock
    .mockResolvedValueOnce(response({ shops: [store], pagination: page }))
    .mockResolvedValueOnce(
      response({
        shops: [bakery],
        pagination: { ...page, currentPage: 2, nextCursor: null },
      }),
    );
  await renderScreen(<AllShopsScreen />);
  expect(await screen.findByText(store.name)).toBeOnTheScreen();
  expect(screen.queryByText("Map View")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText(bakery.name)).toBeOnTheScreen();
  expect(fetchMock.mock.calls[1][0]).toEqual(
    `https://api.test/api/shops?cursor=${cursor}&limit=10`,
  );
});

it("displays coordinates, Open in Maps and manual entry on web without a picker or map preview", async () => {
  const user = userEvent.setup();
  fetchMock.mockResolvedValueOnce(response(store));
  await renderScreen(<ShopDetailScreen />);
  expect(await screen.findByText("19.119697, 72.84642")).toBeOnTheScreen();
  expect(
    screen.getByRole("button", { name: "Open in Maps" }),
  ).toBeOnTheScreen();
  expect(screen.queryByTestId("shop-map-canvas")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Edit shop" }));
  await user.press(screen.getByRole("button", { name: "Replace location" }));
  expect(screen.getByLabelText("Latitude")).toBeOnTheScreen();
  expect(screen.getByLabelText("Longitude")).toBeOnTheScreen();
  expect(screen.queryByText("Pick on map")).not.toBeOnTheScreen();
});

it("rejects invalid visit lists and shows session and review separately after retry", async () => {
  const user = userEvent.setup();
  const visits = [
    {
      id: "57107d84-18a1-4b56-8439-e36a4981e1fd",
      tenantId: store.tenantId,
      shopId: store.id,
      shopName: store.name,
      salesmanId: "e9d3ddeb-9406-44cf-adc1-275fd58c74ae",
      startedAt: "2026-12-05T00:00:00Z",
      expiresAt: "2026-12-05T00:30:00Z",
      sessionStatus: "expired",
      reviewStatus: "review_required",
      notes: null,
    },
  ];
  fetchMock
    .mockResolvedValueOnce(response({ visits: [{}], pagination }))
    .mockResolvedValueOnce(response({ visits, pagination }));
  const client = await renderScreen(<RecentVisitsList />);
  expect(await screen.findByText("Invalid server response.")).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Expired")).toBeOnTheScreen();
  expect(screen.getByText(/Needs review/)).toBeOnTheScreen();
  expect(screen.queryByText("Completed")).not.toBeOnTheScreen();
  expect(
    client.getQueryData(["business", "admin", "visits", { page: 1, limit: 5 }]),
  ).toEqual({ visits, pagination });
});

it("starts a new server search from page one and combines it with the approval filter", async () => {
  const user = userEvent.setup();
  const page = {
    ...pagination,
    totalPages: 2,
    totalCount: 11,
    limit: 10,
    nextCursor: "s".repeat(80),
  };
  fetchMock
    .mockResolvedValueOnce(response({ shops: [bakery], pagination: page }))
    .mockResolvedValueOnce(
      response({
        shops: [store],
        pagination: { ...page, currentPage: 2, nextCursor: null },
      }),
    )
    .mockResolvedValueOnce(response({ shops: [bakery], pagination }))
    .mockResolvedValueOnce(
      response({
        shops: [],
        pagination: { ...pagination, totalCount: 0, totalPages: 0 },
      }),
    );
  await renderScreen(<AllShopsScreen />);
  await user.press(await screen.findByRole("button", { name: "Next" }));
  expect(await screen.findByText(store.name)).toBeOnTheScreen();
  await user.type(screen.getByLabelText("Search by name"), "Corner");
  expect(await screen.findByText(bakery.name)).toBeOnTheScreen();
  expect(fetchMock.mock.calls[2][0]).toBe(
    "https://api.test/api/shops?page=1&limit=10&search=Corner",
  );
  await user.press(
    screen.getByRole("button", { name: "Filter and sort options" }),
  );
  await user.press(
    screen.getByRole("button", { name: "Filter Pending Approval" }),
  );
  await user.press(screen.getByRole("button", { name: "Apply filters" }));
  expect(await screen.findByText("No shops found")).toBeOnTheScreen();
  expect(fetchMock.mock.calls[3][0]).toBe(
    "https://api.test/api/shops?page=1&limit=10&search=Corner&approvalStatus=pending_approval",
  );
});
