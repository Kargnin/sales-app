import {
  render,
  screen,
  fireEvent,
  userEvent,
} from "@testing-library/react-native";
import * as Location from "expo-location";
import { Alert } from "react-native";
import { ShopMapCanvas } from "../../../features/shops/components/ShopMapCanvas";
import { store, bakery, mapItem } from "../../../test/shop-fixtures";

const area = {
  latitude: 19.2,
  longitude: 72.85,
  latitudeDelta: 0.4,
  longitudeDelta: 0.3,
};
const layout = { nativeEvent: { layout: { width: 360, height: 480 } } };

beforeEach(() => jest.clearAllMocks());

it("uses the current reference location for each marker and selects it by id", async () => {
  const select = jest.fn();
  await render(
    <ShopMapCanvas
      shops={[mapItem(store), mapItem(bakery)]}
      region={area}
      onSelectShopFromMap={select}
    />,
  );

  for (const shop of [store, bakery]) {
    const marker = screen.getByTestId(`shop-marker-${shop.id}`);
    const { latitude, longitude } = shop.referenceLocation;
    expect(marker).toHaveProp("coordinate", { latitude, longitude });
    expect(marker).toHaveAccessibleName(`${shop.name}, Approved`);
    expect(marker).not.toHaveProp("title");
    expect(marker).not.toHaveProp("description");
    await fireEvent.press(marker);
    expect(select).toHaveBeenLastCalledWith(shop.id);
  }
});

it("uses the measured first fit once and does not search on pan or restored camera", async () => {
  const search = jest.fn();
  const change = jest.fn();
  const cameraChanged = jest.fn();
  const props = {
    shops: [],
    seedShops: [store, bakery],
    onSelectShopFromMap: jest.fn(),
    onCameraChange: cameraChanged,
    onSearchArea: search,
    onRegionChange: change,
    online: true,
  };
  await render(<ShopMapCanvas {...props} />);
  const map = screen.getByTestId("map-view");
  await fireEvent(map, "layout", layout);
  expect(search).not.toHaveBeenCalled();
  await fireEvent(map, "mapReady");
  expect(search).toHaveBeenCalledTimes(1);
  const fitted = search.mock.calls[0][0];
  expect(fitted.latitude - fitted.latitudeDelta / 2).toBeLessThan(
    store.referenceLocation.latitude,
  );
  expect(fitted.latitude + fitted.latitudeDelta / 2).toBeGreaterThan(
    bakery.referenceLocation.latitude,
  );
  expect(change).toHaveBeenCalledWith(fitted);
  const camera = cameraChanged.mock.calls[0][0];
  await screen.rerender(
    <ShopMapCanvas key="restored" {...props} camera={camera} region={area} />,
  );
  const restored = screen.getByTestId("map-view");
  expect(restored).toHaveProp("initialCamera", camera);
  expect(restored).not.toHaveProp("initialRegion");
  await fireEvent(restored, "mapReady");
  await fireEvent(restored, "layout", layout);
  const pan = { ...area, latitude: 20 };
  await fireEvent(restored, "regionChangeComplete", pan, { isGesture: true });
  expect(change).toHaveBeenLastCalledWith(pan);
  expect(search).toHaveBeenCalledTimes(1);
  await userEvent
    .setup()
    .press(screen.getByRole("button", { name: "Fit shops" }));
  await fireEvent(restored, "regionChangeComplete", fitted, {
    isGesture: false,
  });
  expect(search).toHaveBeenCalledTimes(2);
  expect(search).toHaveBeenLastCalledWith(fitted);
});

it("fits an empty search back to the directory even when the camera is already there", async () => {
  const search = jest.fn();
  const fitted = {
    ...mapItem(store).referenceLocation,
    latitudeDelta: 0.017,
    longitudeDelta: 0.01,
  };
  await render(
    <ShopMapCanvas
      seedShops={[store]}
      shops={[]}
      region={fitted}
      online
      onSelectShopFromMap={jest.fn()}
      onSearchArea={search}
    />,
  );
  await userEvent
    .setup()
    .press(screen.getByRole("button", { name: "Fit shops" }));
  expect(search).toHaveBeenCalledWith(fitted);
});

it("reflects the latest archived status and location, without requesting location access for a preview", async () => {
  await render(<ShopMapCanvas shops={[store]} />);
  expect(
    screen.queryByRole("button", { name: "Recenter map to my location" }),
  ).not.toBeOnTheScreen();
  const latest = {
    ...store,
    archivedAt: store.updatedAt,
    archivedByUserId: store.updatedByUserId,
    approvalStatus: "rejected" as const,
    currentReferenceLocationRevisionId:
      bakery.currentReferenceLocationRevisionId,
    referenceLocation: { ...bakery.referenceLocation, shopId: store.id },
  };
  await screen.rerender(<ShopMapCanvas shops={[latest]} />);
  const marker = screen.getByTestId(`shop-marker-${store.id}`);
  expect(marker).toHaveProp("description", "Rejected · Archived");
  const { latitude, longitude } = latest.referenceLocation;
  expect(marker).toHaveProp("coordinate", { latitude, longitude });
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
});

it("only requests a High fix on explicit recenter and leaves the Shop marker unchanged", async () => {
  const user = userEvent.setup();
  const search = jest.fn();
  jest
    .mocked(Location.requestForegroundPermissionsAsync)
    .mockResolvedValueOnce({
      granted: true,
      status: Location.PermissionStatus.GRANTED,
      canAskAgain: true,
      expires: "never",
      android: { accuracy: "fine" },
    });
  jest.mocked(Location.hasServicesEnabledAsync).mockResolvedValueOnce(true);
  jest.mocked(Location.getCurrentPositionAsync).mockResolvedValueOnce({
    timestamp: Date.now(),
    coords: {
      latitude: 20,
      longitude: 73,
      accuracy: 15,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
    },
  });
  await render(
    <ShopMapCanvas
      shops={[mapItem(store)]}
      region={area}
      online
      onSearchArea={search}
      onSelectShopFromMap={jest.fn()}
    />,
  );
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  await user.press(
    screen.getByRole("button", { name: "Recenter map to my location" }),
  );
  expect(Location.getCurrentPositionAsync).toHaveBeenCalledWith({
    accuracy: Location.Accuracy.High,
  });
  const near = {
    latitude: 20,
    longitude: 73,
    latitudeDelta: 0.023,
    longitudeDelta: 0.02,
  };
  await fireEvent(
    screen.getByTestId("map-view"),
    "regionChangeComplete",
    near,
    { isGesture: false },
  );
  expect(search).toHaveBeenCalledWith(near);
  const { latitude, longitude } = store.referenceLocation;
  expect(screen.getByTestId(`shop-marker-${store.id}`)).toHaveProp(
    "coordinate",
    { latitude, longitude },
  );
});

it.each([
  [false, "permission denied"],
  [true, "services are off"],
] as const)(
  "keeps the map usable when location is blocked (permission granted %s)",
  async (granted, message) => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const search = jest.fn();
    jest
      .mocked(Location.requestForegroundPermissionsAsync)
      .mockResolvedValueOnce({
        granted,
        canAskAgain: true,
        expires: "never",
        status: granted
          ? Location.PermissionStatus.GRANTED
          : Location.PermissionStatus.DENIED,
      });
    if (granted)
      jest
        .mocked(Location.hasServicesEnabledAsync)
        .mockResolvedValueOnce(false);
    await render(
      <ShopMapCanvas
        shops={[mapItem(store)]}
        region={area}
        online
        onSearchArea={search}
        onSelectShopFromMap={jest.fn()}
      />,
    );
    await userEvent
      .setup()
      .press(
        screen.getByRole("button", { name: "Recenter map to my location" }),
      );
    expect(alert).toHaveBeenCalledWith(
      "Couldn’t center the map",
      expect.stringContaining(message),
    );
    expect(search).not.toHaveBeenCalled();
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Fit shops" })).toBeEnabled();
    alert.mockRestore();
  },
);

it("does not invent a map location for an empty result set", async () => {
  await render(<ShopMapCanvas shops={[]} />);
  expect(screen.queryByTestId("map-view")).not.toBeOnTheScreen();
});
