import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
} from "@testing-library/react-native";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { router } from "expo-router";
import AllShopsScreen from "../../../../app/(admin)/shops/index";
import { shopMapBounds } from "../../../hooks/queries/useShopMap";
import { useAuthStore } from "../../../stores/authStore";
import {
  bakery,
  emptyFieldActivity,
  mapItem,
  shopAdmin,
  store,
} from "../../../test/shop-fixtures";

jest.mock("../../../lib/constants", () => ({
  API_BASE_URL: "https://api.test",
}));
jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  useIsFocused: () => true,
}));

const originalFetch = globalThis.fetch;
const area = jest.fn();
const directory = jest.fn();
const response = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status });
const cursor = "s".repeat(80);
const pagination = {
  currentPage: 1,
  totalCount: 11,
  totalPages: 2,
  nextCursor: cursor,
  limit: 10,
};
const button = (name: string) => screen.getByRole("button", { name });
const marker = "shop-marker-" + store.id;
const nearby = {
  ...mapItem(bakery),
  referenceLocation: mapItem(store).referenceLocation,
};
const results = () =>
  response({ shops: [mapItem(store), nearby], hasMore: false });

beforeEach(() => {
  useAuthStore.setState({ status: "signedIn", user: shopAdmin });
  directory.mockImplementation(() => response({ shops: [store], pagination }));
  area.mockImplementation(results);
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith("/api/dashboard/metrics"))
      return response(emptyFieldActivity);
    if (String(url).endsWith("/api/shops/map")) return area(init);
    return directory(String(url));
  };
});
afterEach(() => {
  onlineManager.setOnline(true);
  globalThis.fetch = originalFetch;
  area.mockReset();
  directory.mockReset();
  jest.clearAllMocks();
});

async function openDirectory() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  await render(
    <QueryClientProvider client={client}>
      <AllShopsScreen />
    </QueryClientProvider>,
  );
  await screen.findByText(store.name);
  return client;
}

async function readyMap() {
  await fireEvent(screen.getByTestId("shop-map-view"), "layout", {
    nativeEvent: { layout: { width: 360, height: 680 } },
  });
  const map = screen.getByTestId("map-view");
  await fireEvent(map, "layout", {
    nativeEvent: { layout: { width: 360, height: 440 } },
  });
  await fireEvent(map, "mapReady");
  return map;
}

it("queries only confirmed bounds, keeps off-page matches and restores the last pan, selection and grid page", async () => {
  const user = userEvent.setup();
  directory.mockImplementation((url: string) =>
    url.includes("cursor=")
      ? response({
          shops: [store],
          pagination: { ...pagination, currentPage: 2, nextCursor: null },
        })
      : response({ shops: [store], pagination }),
  );
  await openDirectory();
  await user.press(button("Next"));
  await screen.findByText("Page 2 of 2");
  await user.scrollTo(screen.getByTestId("shop-grid-view"), {
    y: 120,
    contentSize: { width: 360, height: 900 },
    layoutMeasurement: { width: 360, height: 500 },
  });
  await user.press(button("Switch to Map view"));
  const map = await readyMap();
  await screen.findByTestId(marker);
  expect(area.mock.calls[0][0]).toMatchObject({
    method: "POST",
    headers: { "X-Expected-User": shopAdmin.id },
  });
  expect(screen.queryByText("Page 2 of 2")).not.toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId("shop-marker-" + bakery.id));
  expect(button("View details for " + bakery.name)).toBeSelected();
  await user.press(button("View details for " + bakery.name));
  expect(router.push).toHaveBeenCalledWith(`/(admin)/shops/${bakery.id}`);
  const moved = {
    latitude: 19,
    longitude: 73,
    latitudeDelta: 2,
    longitudeDelta: 2,
  };
  await fireEvent(map, "regionChangeComplete", moved, { isGesture: true });
  expect(area).toHaveBeenCalledTimes(1);
  await user.press(button("Search this area"));
  expect(JSON.parse(area.mock.calls[1][0].body)).toMatchObject({
    north: 20,
    south: 18,
    west: 72,
    east: 74,
  });
  expect(JSON.parse(area.mock.calls[1][0].body)).not.toHaveProperty("cursor");
  await screen.findByTestId(marker);
  await fireEvent.press(screen.getByTestId("shop-marker-" + bakery.id));
  await fireEvent(map, "requestClose");
  expect(screen.getByText("Page 2 of 2")).toBeVisible();
  expect(screen.getByTestId("shop-grid-view")).toHaveProp("contentOffset", {
    x: 0,
    y: 120,
  });
  expect(directory).toHaveBeenCalledTimes(2);
  await user.press(button("Switch to Map view"));
  const restored = await readyMap();
  expect(restored).toHaveProp("initialCamera", {
    center: { latitude: moved.latitude, longitude: moved.longitude },
    heading: 0,
    pitch: 0,
    zoom: 12,
  });
  expect(
    await screen.findByRole("button", {
      name: "View details for " + bakery.name,
    }),
  ).toBeSelected();
  expect(area).toHaveBeenCalledTimes(3);
});

it("refines a confirmed area without losing an unconfirmed pan or keeping the old selection", async () => {
  const user = userEvent.setup();
  await openDirectory();
  await user.press(button("Switch to Map view"));
  const map = await readyMap();
  await screen.findByTestId(marker);
  const confirmed = {
    latitude: 19,
    longitude: 73,
    latitudeDelta: 2,
    longitudeDelta: 2,
  };
  await fireEvent(map, "regionChangeComplete", confirmed, { isGesture: true });
  await user.press(button("Search this area"));
  await screen.findByTestId(marker);
  await fireEvent.press(screen.getByTestId("shop-marker-" + bakery.id));
  await fireEvent(
    map,
    "regionChangeComplete",
    { ...confirmed, latitude: 21 },
    { isGesture: true },
  );
  area.mockResolvedValueOnce(response({ shops: [], hasMore: false }));
  directory.mockResolvedValueOnce(
    response({
      shops: [],
      pagination: {
        ...pagination,
        nextCursor: null,
        totalCount: 0,
        totalPages: 0,
      },
    }),
  );
  await user.type(screen.getByLabelText("Search by name"), "missing");
  expect(
    await screen.findByText("No shops in the previous area"),
  ).toBeVisible();
  expect(JSON.parse(area.mock.calls.at(-1)[0].body)).toMatchObject({
    north: 20,
    south: 18,
    east: 74,
    west: 72,
    search: "missing",
  });
  expect(map).toBeOnTheScreen();
  expect(button("Search this area")).toBeEnabled();
  expect(button("Switch to Grid view")).toBeEnabled();
  expect(screen.queryByTestId(marker)).not.toBeOnTheScreen();
  await user.press(button("Clear search"));
  await screen.findByTestId(marker);
  expect(button("View details for " + store.name)).toBeSelected();
  await user.press(button("Filter shops"));
  expect(screen.queryByText("Sort by")).not.toBeOnTheScreen();
  await user.press(button("Filter Approved"));
  await user.press(button("Include archived"));
  await user.press(button("Apply filters"));
  await screen.findByTestId(marker);
  expect(JSON.parse(area.mock.calls.at(-1)[0].body)).toMatchObject({
    north: 20,
    south: 18,
    east: 74,
    west: 72,
    approvalStatus: "approved",
    includeArchived: "true",
  });
  await user.press(button("Switch to Grid view"));
  expect(screen.getByText(/Including archived/)).toBeVisible();
  expect(screen.getByText("Page 1 of 2")).toBeVisible();
  expect(directory.mock.calls.at(-1)[0]).toContain(
    "approvalStatus=approved&includeArchived=true",
  );
});

it("uses the new matching list page to frame a map after editing search outside the map", async () => {
  const user = userEvent.setup();
  await openDirectory();
  await user.press(button("Switch to Map view"));
  const map = await readyMap();
  await screen.findByTestId(marker);
  await fireEvent(
    map,
    "regionChangeComplete",
    {
      latitude: 21,
      longitude: 79,
      latitudeDelta: 1,
      longitudeDelta: 1,
    },
    { isGesture: true },
  );
  await user.press(button("Switch to Grid view"));
  directory.mockResolvedValueOnce(response({ shops: [bakery], pagination }));
  await user.type(screen.getByLabelText("Search by name"), "Corner");
  await screen.findByText(bakery.name);
  await user.press(button("Switch to Map view"));
  const next = await readyMap();
  expect(next.props.initialRegion.latitude).toBeCloseTo(
    bakery.referenceLocation.latitude,
  );
  expect(JSON.parse(area.mock.calls.at(-1)[0].body).search).toBe("Corner");
  expect(
    screen.queryByRole("button", { name: "Search this area" }),
  ).not.toBeOnTheScreen();
});

it("keeps the grid reachable after a failed read and cancels a retry on close", async () => {
  const user = userEvent.setup();
  let finish!: (response: Response) => void;
  area.mockRejectedValueOnce(new Error("offline")).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await openDirectory();
  await user.press(button("Switch to Map view"));
  await readyMap();
  await screen.findByText("Couldn’t load shops in this area.");
  expect(button("Switch to Grid view")).toBeEnabled();
  await user.press(button("Retry"));
  const pending = area.mock.calls[1][0].signal;
  await user.press(button("Switch to Grid view"));
  expect(pending.aborted).toBe(true);
  await act(() => finish(results()));
  expect(screen.getByText(store.name)).toBeVisible();
});

it("marks cached shops offline and evicts all map results on a denied map refresh", async () => {
  const user = userEvent.setup();
  const client = await openDirectory();
  await user.press(button("Switch to Map view"));
  await readyMap();
  await screen.findByTestId(marker);
  await act(() => onlineManager.setOnline(false));
  expect(screen.getByText(/Showing saved shops/)).toBeVisible();
  expect(screen.getByTestId(marker)).toBeOnTheScreen();
  area.mockResolvedValueOnce(response({ error: "Forbidden" }, 403));
  await act(() => onlineManager.setOnline(true));
  expect(area).toHaveBeenCalledTimes(2);
  expect(await screen.findByText("Access denied")).toBeVisible();
  expect(screen.queryByTestId(marker)).not.toBeOnTheScreen();
  expect(
    client.getQueriesData({
      queryKey: [shopAdmin.tenantId, shopAdmin.id, "shops", "map"],
    }),
  ).toEqual([]);
});

it("preserves date-line crossing and clamps the global extent", () => {
  expect(
    shopMapBounds({
      latitude: 80,
      longitude: 179,
      latitudeDelta: 40,
      longitudeDelta: 6,
    }),
  ).toEqual({ north: 90, south: 60, west: 176, east: -178 });
  expect(
    shopMapBounds({
      latitude: 0,
      longitude: -8,
      latitudeDelta: 200,
      longitudeDelta: 360,
    }),
  ).toEqual({ north: 90, south: -90, west: -180, east: 180 });
});
