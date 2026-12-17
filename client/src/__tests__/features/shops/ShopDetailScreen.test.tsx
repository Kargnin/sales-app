import { render, screen, userEvent } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Platform } from "react-native";
import AllShopsScreen from "../../../../app/(admin)/shops/index";
import ShopDetailScreen from "../../../../app/(admin)/shops/[id]";
import { shopAdmin, store } from "../../../test/shop-fixtures";
import { useAuthStore } from "../../../stores/authStore";

jest.mock("../../../lib/constants", () => ({
  API_BASE_URL: "https://api.test",
}));
jest.mock("expo-router", () => ({
  useIsFocused: () => true,
  useLocalSearchParams: () => ({ id: "4939da4d-19eb-45c1-be3a-fdb311874194" }),
  useNavigation: () => ({ addListener: () => jest.fn() }),
  Stack: { Screen: () => null },
}));

const mockMapsConfig = { androidMapsConfigured: false };
jest.mock("expo-constants", () => ({
  get expoConfig() {
    return { extra: mockMapsConfig };
  },
}));

const fetchMock = jest.fn();
const originalFetch = globalThis.fetch;
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
const detailKey = [shopAdmin.tenantId, shopAdmin.id, "shops", store.id];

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
      : fetchMock(input, init);
  fetchMock.mockResolvedValueOnce(response(store));
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  fetchMock.mockReset();
});

async function renderShop() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  await render(
    <QueryClientProvider client={queryClient}>
      <ShopDetailScreen />
    </QueryClientProvider>,
  );
  await screen.findByText(store.name);
  return queryClient;
}

it("shows the server-reported revision and trust separately from approval", async () => {
  const client = await renderShop();
  expect(client.getQueryData(detailKey)).toEqual(store);
  expect(screen.getByText(store.primaryPhone)).toBeOnTheScreen();
  expect(screen.getByText("Approved")).toBeOnTheScreen();
  expect(screen.getByText("Manual pin · Revision 2")).toBeOnTheScreen();
  expect(
    screen.getByText("Awaiting confirmation · Untrusted"),
  ).toBeOnTheScreen();
  expect(
    screen.getByRole("button", { name: "Open in Maps" }),
  ).toBeOnTheScreen();
  expect(screen.getByTestId("shop-map-canvas")).toBeOnTheScreen();
});

it("clears an address without replacing location and keeps the receipt if refresh fails", async () => {
  const client = await renderShop();
  const user = userEvent.setup();
  const updated = { ...store, addressLine: null, version: 4 };
  fetchMock
    .mockResolvedValueOnce(response(updated))
    .mockRejectedValueOnce(new TypeError("offline"));
  await user.press(screen.getByRole("button", { name: "Edit shop" }));
  await user.clear(screen.getByLabelText("Address (optional)"));
  await user.press(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText(/Unable to reach/)).toBeOnTheScreen();
  expect(client.getQueryData(detailKey)).toEqual(updated);
  expect(screen.queryByText("12 Market Road")).not.toBeOnTheScreen();
  expect(fetchMock.mock.calls[1][1].method).toBe("PATCH");
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    submissionId: expect.any(String),
    expectedVersion: 3,
    addressLine: null,
  });
});

it("replaces location only with a complete proposal and preserves the draft on conflict", async () => {
  await renderShop();
  const user = userEvent.setup();
  fetchMock
    .mockResolvedValueOnce(
      response(
        { error: "Shop has changed", current: { ...store, version: 4 } },
        409,
      ),
    )
    .mockResolvedValueOnce(response({ ...store, version: 4 }));
  await user.press(screen.getByRole("button", { name: "Edit shop" }));
  await user.press(screen.getByRole("button", { name: "Replace location" }));
  await user.type(screen.getByLabelText("Latitude"), "19");
  await user.press(screen.getByRole("button", { name: "Save changes" }));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await user.type(screen.getByLabelText("Longitude"), "72");
  await user.press(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText(/This shop has changed/)).toBeOnTheScreen();
  expect(screen.getByLabelText("Latitude")).toHaveDisplayValue("19");
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    submissionId: expect.any(String),
    expectedVersion: 3,
    referenceLocation: { source: "manual", latitude: 19, longitude: 72 },
  });
});

describe("Android Maps configuration", () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, "OS", "android");
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([false, true])(
    "guards the detail, picker and map toggle with configured=%s",
    async (configured) => {
      mockMapsConfig.androidMapsConfigured = configured;
      const user = userEvent.setup();
      const client = await renderShop();
      const message = "Google Maps is not configured in this Android build.";
      expect(
        screen.getByRole("button", { name: "Open in Maps" }),
      ).toBeOnTheScreen();
      if (configured) {
        expect(screen.getByTestId("map-view")).toBeOnTheScreen();
      } else {
        expect(screen.getByText(message)).toBeOnTheScreen();
        expect(screen.queryByTestId("map-view")).not.toBeOnTheScreen();
      }

      await user.press(screen.getByRole("button", { name: "Edit shop" }));
      await user.press(
        screen.getByRole("button", { name: "Replace location" }),
      );
      expect(screen.getByLabelText("Latitude")).toBeOnTheScreen();
      expect(
        screen.getByRole("button", { name: "Use current location" }),
      ).toBeEnabled();
      if (configured) {
        await user.press(screen.getByRole("button", { name: "Pick on map" }));
        expect(screen.getByTestId("map-view")).toBeOnTheScreen();
      } else {
        expect(screen.getByText(message)).toBeOnTheScreen();
        expect(screen.queryByText("Pick on map")).not.toBeOnTheScreen();
      }

      fetchMock.mockResolvedValueOnce(
        response({
          shops: [store],
          pagination: {
            nextCursor: null,
            currentPage: 1,
            totalCount: 1,
            totalPages: 1,
            limit: 10,
          },
        }),
      );
      await screen.rerender(
        <QueryClientProvider client={client}>
          <AllShopsScreen />
        </QueryClientProvider>,
      );
      await screen.findByText(store.name);
      if (configured) {
        await user.press(
          screen.getByRole("button", { name: "Switch to Map view" }),
        );
        expect(screen.getByTestId("map-view")).toBeOnTheScreen();
      } else {
        expect(screen.getByText(message)).toBeOnTheScreen();
        expect(screen.queryByText("Map View")).not.toBeOnTheScreen();
        expect(screen.queryByTestId("map-view")).not.toBeOnTheScreen();
      }
    },
  );
});
