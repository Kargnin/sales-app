import { act, render, screen, userEvent } from "@testing-library/react-native";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import AllShopsScreen from "../../../../app/(admin)/shops/index";
import ShopDetailScreen from "../../../../app/(admin)/shops/[id]";
import DashboardScreen from "../../../../app/(admin)/dashboard";
import RegisterNewShopScreen from "../../../../app/(admin)/shops/new";
import { useAuthStore } from "../../../stores/authStore";
import { visitRow } from "../../../test/visit-detail";
import { store, bakery, shopAdmin } from "../../../test/shop-fixtures";

jest.mock("../../../lib/constants", () => ({
  API_BASE_URL: "https://api.test",
}));
jest.mock("expo-router/react-navigation", () => ({
  usePreventRemove: jest.fn(),
}));
jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: jest.fn(), back: jest.fn() }),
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
  useAuthStore.setState({ status: "signedIn", user: shopAdmin });
  globalThis.fetch = async (input, init) =>
    String(input).endsWith("/api/dashboard/metrics")
      ? response({
          totalRevenue: "0.00",
          activeSalesmen: 1,
          pendingApprovals: 3,
          totalVisits: 0,
        })
      : String(input).includes("/api/orders?")
        ? response({ orders: [], pagination })
        : fetchMock(input, init);
});
afterEach(() => {
  onlineManager.setOnline(true);
  globalThis.fetch = originalFetch;
  fetchMock.mockReset();
});

async function renderScreen(element: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      mutations: { gcTime: Infinity, networkMode: "always" },
      queries: { retry: false, gcTime: Infinity },
    },
  });
  await render(
    <QueryClientProvider client={client}>{element}</QueryClientProvider>,
  );
  return client;
}

it("waits for reconnection without a false empty list or approval count and evicts denied shops", async () => {
  onlineManager.setOnline(false);
  fetchMock
    .mockResolvedValueOnce(response({ shops: [store], pagination }))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }),
    );
  const client = await renderScreen(<AllShopsScreen />);
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Reconnect to load shops.",
  );
  expect(screen.queryByLabelText("Loading shops")).not.toBeOnTheScreen();
  expect(screen.queryByText("No shops found")).not.toBeOnTheScreen();
  expect(fetchMock).not.toHaveBeenCalled();

  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByText(store.name)).toBeVisible();
  expect(await screen.findByText("Pending approvals (3)")).toBeVisible();
  await act(() => onlineManager.setOnline(false));
  expect(screen.getByRole("alert")).toHaveTextContent(/Showing saved shops/);
  expect(screen.getByText(store.name)).toBeVisible();
  expect(screen.getByText("Pending approvals")).toBeVisible();

  await act(() => onlineManager.setOnline(true));
  expect(
    await screen.findByRole("heading", { name: "Access denied" }),
  ).toBeVisible();
  expect(screen.queryByText(store.name)).not.toBeOnTheScreen();
  expect(
    client.getQueriesData({
      queryKey: [shopAdmin.tenantId, shopAdmin.id, "shops"],
    }),
  ).toEqual([]);
});

it("hides an empty Shop result offline and after a failed refresh until retry", async () => {
  const user = userEvent.setup();
  fetchMock
    .mockResolvedValueOnce(
      response({
        shops: [],
        pagination: { ...pagination, totalCount: 0, totalPages: 0 },
      }),
    )
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(response({ shops: [store], pagination }));
  await renderScreen(<AllShopsScreen />);
  expect(await screen.findByText("No shops found")).toBeVisible();
  await act(() => onlineManager.setOnline(false));
  expect(screen.getByRole("alert")).toHaveTextContent(
    /Reconnect to refresh shops/,
  );
  expect(screen.queryByText("No shops found")).not.toBeOnTheScreen();
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
  expect(screen.queryByText("No shops found")).not.toBeOnTheScreen();
  expect(screen.queryByText("0 shops")).not.toBeOnTheScreen();
  expect(screen.queryByLabelText("Loading shops")).not.toBeOnTheScreen();
  await user.press(button("Retry"));
  expect(await screen.findByText(store.name)).toBeVisible();
});

it("loads an offline shop only after reconnect and disables edits when the saved copy is stale", async () => {
  onlineManager.setOnline(false);
  fetchMock.mockResolvedValueOnce(response(store));
  await renderScreen(<ShopDetailScreen />);
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Reconnect to load this shop.",
  );
  expect(screen.queryByLabelText("Loading shop")).not.toBeOnTheScreen();
  await act(() => onlineManager.setOnline(true));
  expect(await screen.findByText(store.name)).toBeVisible();
  await act(() => onlineManager.setOnline(false));
  expect(screen.getByRole("alert")).toHaveTextContent(
    /Showing saved shop details/,
  );
  expect(button("Edit shop")).toBeDisabled();
  expect(button("Archive shop")).toBeDisabled();
});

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
    `https://api.test/api/shops?cursor=${cursor}&limit=10&sort=name_asc`,
  );
});

it("retries a failed refresh of both saved shops and pending approvals in one tap", async () => {
  const user = userEvent.setup();
  const online = globalThis.fetch;
  fetchMock
    .mockResolvedValueOnce(response({ shops: [store], pagination }))
    .mockResolvedValueOnce(response({ shops: [bakery], pagination }));
  const client = await renderScreen(<AllShopsScreen />);
  expect(await screen.findByText("Pending approvals (3)")).toBeVisible();
  globalThis.fetch = jest.fn().mockRejectedValue(new TypeError("offline"));
  await act(() => client.invalidateQueries());
  expect(await screen.findByText(/Showing saved shops/)).toBeVisible();
  expect(screen.getByText(store.name)).toBeVisible();
  expect(screen.getByText("Pending approvals")).toBeVisible();
  globalThis.fetch = online;
  await user.press(button("Retry"));
  expect(await screen.findByText(bakery.name)).toBeVisible();
  expect(await screen.findByText("Pending approvals (3)")).toBeVisible();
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
  const visits = [{ ...visitRow, sessionStatus: "expired" }];
  fetchMock
    .mockResolvedValueOnce(response({ visits: [{}], pagination }))
    .mockResolvedValueOnce(response({ visits, pagination }));
  const client = await renderScreen(<DashboardScreen />);
  expect(await screen.findByText("Invalid server response.")).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText(/Expired/)).toBeOnTheScreen();
  expect(screen.getByText(/Needs review/)).toBeOnTheScreen();
  expect(screen.queryByText("Completed")).not.toBeOnTheScreen();
  expect(
    client.getQueryData([
      shopAdmin.tenantId,
      shopAdmin.id,
      "visits",
      { page: 1, limit: 3 },
    ]),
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
    "https://api.test/api/shops?page=1&limit=10&search=Corner&sort=name_asc",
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
    "https://api.test/api/shops?page=1&limit=10&search=Corner&sort=name_asc&approvalStatus=pending_approval",
  );
});

const button = (name: string) => screen.getByRole("button", { name });

it("registers on web with a country code and manual coordinates, then offers an explicit next action", async () => {
  const user = userEvent.setup();
  fetchMock.mockResolvedValueOnce(response(store));
  await renderScreen(<RegisterNewShopScreen />);
  await user.paste(
    screen.getByLabelText("Shop name"),
    "  Shree General Store ",
  );
  const phone = screen.getByLabelText("Primary phone");
  expect(phone).toHaveProp("accessibilityHint", "Required");
  await user.paste(phone, "9876543210");
  await user.press(button("Continue"));
  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent(/country code, with 8 to 15/);
  expect(alert).toHaveProp("accessibilityLiveRegion", "polite");
  expect(phone).toHaveProp(
    "accessibilityHint",
    expect.stringMatching(/country code/),
  );
  await user.clear(phone);
  await user.paste(phone, "+91 (98765) 432-10");
  await user.press(button("Continue"));
  expect(
    screen.queryByRole("button", { name: /Pick on map|Use current location/ }),
  ).not.toBeOnTheScreen();
  expect(screen.queryByTestId("shop-map-canvas")).not.toBeOnTheScreen();
  await user.paste(
    screen.getByLabelText("Address (optional)"),
    " 12 Market Road ",
  );
  await user.paste(screen.getByLabelText("Latitude"), "19.119697");
  await user.paste(screen.getByLabelText("Longitude"), "72.84642");
  await user.press(button("Submit"));
  expect(await screen.findByText("Shop Registered!")).toBeVisible();
  expect(button("View shop")).toBeEnabled();
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
    name: store.name,
    primaryPhone: store.primaryPhone,
    addressLine: store.addressLine,
    referenceLocation: {
      source: "manual",
      latitude: 19.119697,
      longitude: 72.84642,
    },
    submissionId: expect.any(String),
  });
});

it("edits identity and replaces trusted device evidence with an unconfirmed web proposal", async () => {
  const user = userEvent.setup();
  const trusted = {
    ...store,
    version: 2,
    referenceLocation: {
      ...store.referenceLocation,
      source: "device_current",
      requestedAccuracy: "highest",
      reportedHorizontalAccuracyM: 10,
      fixTime: store.updatedAt,
      permissionPrecision: "precise",
      mockedSignal: "not_mocked",
      confirmationStatus: "confirmed",
      trustStatus: "trusted",
      confirmedAt: store.updatedAt,
      confirmedByUserId: shopAdmin.id,
      id: bakery.referenceLocation.id,
      revisionNumber: 1,
    },
    currentReferenceLocationRevisionId: bakery.referenceLocation.id,
  };
  const saved = {
    ...store,
    name: "Updated store",
    primaryPhone: "+919876543211",
  };
  fetchMock
    .mockResolvedValueOnce(response(trusted))
    .mockResolvedValueOnce(response(saved))
    .mockResolvedValueOnce(response(saved));
  await renderScreen(<ShopDetailScreen />);
  expect(await screen.findByText("Confirmed · Trusted")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Confirm location" }),
  ).not.toBeOnTheScreen();
  await user.press(button("Edit shop"));
  for (const [label, value] of [
    ["Shop name", saved.name],
    ["Primary phone", "+91 98765 43211"],
  ]) {
    const field = screen.getByLabelText(label);
    await user.clear(field);
    await user.paste(field, value);
  }
  await user.press(button("Replace location"));
  await user.paste(screen.getByLabelText("Latitude"), "19.119697");
  await user.paste(screen.getByLabelText("Longitude"), "72.84642");
  await user.press(button("Save changes"));
  expect(await screen.findByText("Manual pin · Revision 2")).toBeVisible();
  expect(screen.getByText("Awaiting confirmation · Untrusted")).toBeVisible();
  expect(screen.getByText(saved.name)).toBeVisible();
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    expectedVersion: 2,
    name: saved.name,
    primaryPhone: saved.primaryPhone,
    referenceLocation: {
      source: "manual",
      latitude: 19.119697,
      longitude: 72.84642,
    },
    submissionId: expect.any(String),
  });
});

it("orders all pages on the server and starts again when archived records are included", async () => {
  const user = userEvent.setup();
  const page = {
    ...pagination,
    nextCursor: "z".repeat(80),
    totalCount: 11,
    totalPages: 2,
    limit: 10,
  };
  const archived = {
    ...store,
    approvalStatus: "pending_approval",
    archivedByUserId: shopAdmin.id,
    archivedAt: store.updatedAt,
  };
  fetchMock
    .mockResolvedValueOnce(response({ shops: [bakery], pagination: page }))
    .mockResolvedValueOnce(response({ shops: [store], pagination: page }))
    .mockResolvedValueOnce(
      response({
        shops: [bakery],
        pagination: { ...page, currentPage: 2, nextCursor: null },
      }),
    )
    .mockResolvedValueOnce(response({ shops: [archived], pagination }));
  await renderScreen(<AllShopsScreen />);
  await screen.findByText(bakery.name);
  await user.press(button("Filter and sort options"));
  await user.press(button("Sort by Name (Z-A)"));
  await user.press(button("Apply filters"));
  await screen.findByText(store.name);
  await user.press(button("Next"));
  await screen.findByText(bakery.name);
  expect(fetchMock.mock.calls[2][0]).toContain(
    `cursor=${page.nextCursor}&limit=10&sort=name_desc`,
  );
  await user.press(button("Filter and sort options"));
  await user.press(button("Include archived"));
  await user.press(button("Apply filters"));
  expect(await screen.findByText("Pending Approval · Archived")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /Review|Switch to Map/ }),
  ).not.toBeOnTheScreen();
  expect(fetchMock.mock.calls[3][0]).toContain(
    "page=1&limit=10&sort=name_desc&includeArchived=true",
  );
});

it("distinguishes pending completion from GPS verification and hides revoked dashboard data", async () => {
  const visits = [
    {
      ...visitRow,
      sessionStatus: "active",
      reviewStatus: "pending_completion",
      canReview: false,
    },
  ];
  fetchMock
    .mockResolvedValueOnce(response({ visits, pagination }))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }),
    );
  const client = await renderScreen(<DashboardScreen />);
  expect(await screen.findByText("Pending completion")).toBeVisible();
  expect(screen.queryByText("GPS verified")).not.toBeOnTheScreen();
  await client.invalidateQueries({
    queryKey: [shopAdmin.tenantId, shopAdmin.id, "visits"],
  });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /account can’t open this page/,
  );
  expect(screen.queryByText(store.name)).not.toBeOnTheScreen();
});
