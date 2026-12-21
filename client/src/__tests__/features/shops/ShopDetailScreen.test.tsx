import { act, render, screen, userEvent } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { shopTransitionSchemas, type Shop } from "@sales-app/shared";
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
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  fetchMock.mockReset();
});

async function renderShop(shop: Shop = store) {
  fetchMock.mockResolvedValueOnce(response(shop));
  const queryClient = new QueryClient({
    defaultOptions: {
      mutations: { gcTime: Infinity, networkMode: "always" },
      queries: { retry: false, gcTime: Infinity },
    },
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
  await user.press(button("Replace location"));
  await user.type(screen.getByLabelText("Latitude"), "12");
  await user.press(button("Keep current location"));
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
            nextCursor: "s".repeat(80),
            currentPage: 1,
            totalCount: 11,
            totalPages: 2,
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
        expect(
          screen.queryByRole("button", { name: "Next" }),
        ).not.toBeOnTheScreen();
        expect(screen.queryByText("Register Shop")).not.toBeOnTheScreen();
        await user.press(button("Switch to Grid view"));
        expect(screen.queryByTestId("map-view")).not.toBeOnTheScreen();
        expect(button("Next")).toBeEnabled();
      } else {
        expect(screen.getByText(message)).toBeOnTheScreen();
        expect(screen.queryByText("Map View")).not.toBeOnTheScreen();
        expect(screen.queryByTestId("map-view")).not.toBeOnTheScreen();
      }
    },
  );
});

const button = (name: string) => screen.getByRole("button", { name });
const endpoint = `https://api.test/api/shops/${store.id}`;

it("confirms a manual revision independently of approval and retries the same lost receipt", async () => {
  const user = userEvent.setup();
  const pending = { ...store, approvalStatus: "pending_approval" as const };
  await renderShop(pending);
  const confirmed = {
    ...pending,
    version: 4,
    referenceLocation: {
      ...pending.referenceLocation,
      confirmationStatus: "confirmed",
      confirmedAt: store.updatedAt,
      confirmedByUserId: shopAdmin.id,
    },
  };
  fetchMock
    .mockRejectedValueOnce(new Error("lost response"))
    .mockResolvedValueOnce(response(confirmed))
    .mockResolvedValueOnce(response(confirmed));
  await user.press(button("Confirm location"));
  expect(screen.getByText(/stays untrusted after confirmation/)).toBeVisible();
  await user.press(button("Cancel"));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await user.press(button("Confirm location"));
  await user.press(button("Confirm revision"));
  expect(await screen.findByText(/Couldn’t confirm the result/)).toBeVisible();
  await user.press(button("Confirm revision"));
  expect(await screen.findByText("Confirmed · Untrusted")).toBeVisible();
  expect(button("Review shop")).toBeEnabled();
  expect(
    screen.queryByRole("button", { name: "Confirm location" }),
  ).not.toBeOnTheScreen();
  const [path, config] = fetchMock.mock.calls[1];
  expect(path).toBe(endpoint + "/reference-location/confirm");
  expect(config.method).toBe("POST");
  expect(
    shopTransitionSchemas["confirm-location"].parse(JSON.parse(config.body)),
  ).toEqual({
    submissionId: expect.any(String),
    expectedVersion: 3,
    expectedReferenceLocationRevisionId: store.referenceLocation.id,
  });
  expect(fetchMock.mock.calls[2][1].body).toBe(config.body);
});

it("drops the pending confirmation when the reference revision changes", async () => {
  const user = userEvent.setup();
  const client = await renderShop();
  await user.press(button("Confirm location"));
  const revision = "145b6572-c7bc-4ab5-bebe-abec92d6a3b1";
  await act(() => {
    client.setQueryData(detailKey, {
      ...store,
      version: 4,
      currentReferenceLocationRevisionId: revision,
      referenceLocation: {
        ...store.referenceLocation,
        id: revision,
        revisionNumber: 3,
      },
    });
  });
  expect(await screen.findByText(/This shop has changed/)).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Confirm revision" }),
  ).not.toBeOnTheScreen();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await user.press(button("Confirm location"));
  expect(screen.getByText(/Revision 3 · 19/)).toBeVisible();
});

it("archives and restores a rejected shop only after acknowledgement, retaining its approval", async () => {
  const user = userEvent.setup();
  const rejected = { ...store, approvalStatus: "rejected" as const };
  const archived = {
    ...rejected,
    version: 4,
    archivedByUserId: shopAdmin.id,
    archivedAt: store.updatedAt,
  };
  const restored = { ...rejected, version: 5 };
  await renderShop(rejected);
  let finish!: (result: Response) => void;
  fetchMock
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce(response(archived))
    .mockResolvedValueOnce(response(restored))
    .mockResolvedValueOnce(response(restored));
  await user.press(button("Archive shop"));
  await user.press(button("Confirm archive"));
  expect(button("Confirm archive")).toBeDisabled();
  expect(screen.queryByText("Rejected · Archived")).not.toBeOnTheScreen();
  await act(() => finish(response(archived)));
  expect(await screen.findByText("Rejected · Archived")).toBeVisible();
  expect(
    screen.queryByRole("button", {
      name: /Edit shop|Review shop|Confirm location|Archive shop/,
    }),
  ).not.toBeOnTheScreen();
  await user.press(button("Restore shop"));
  await user.press(button("Confirm restore"));
  expect(await screen.findByText("Rejected")).toBeVisible();
  expect(button("Approval history")).toBeEnabled();
  for (const [index, action, version] of [
    [1, "archive", 3],
    [3, "restore", 4],
  ] as const) {
    const [path, config] = fetchMock.mock.calls[index];
    expect(path).toBe(endpoint + "/" + action);
    expect(config.method).toBe("POST");
    expect(
      shopTransitionSchemas[action].parse(JSON.parse(config.body)),
    ).toEqual({
      submissionId: expect.any(String),
      expectedVersion: version,
    });
  }
});

it("removes cached detail and dismisses all actions on denial", async () => {
  const user = userEvent.setup();
  const client = await renderShop();
  fetchMock.mockResolvedValueOnce(response({ error: "Not allowed" }, 403));
  await user.press(button("Archive shop"));
  await user.press(button("Confirm archive"));
  expect(await screen.findByText("This shop is unavailable.")).toBeVisible();
  expect(client.getQueryData(detailKey)).toBeUndefined();
  expect(screen.queryByText(store.primaryPhone)).not.toBeOnTheScreen();
  expect(screen.queryByRole("button")).not.toBeOnTheScreen();
});
