import {
  render,
  screen,
  fireEvent,
  userEvent,
} from "@testing-library/react-native";
import * as Location from "expo-location";
import { ShopMapCanvas } from "../../../features/shops/components/ShopMapCanvas";
import { store, bakery } from "../../../test/shop-fixtures";

it("uses the current reference location for each marker and selects it by id", async () => {
  const select = jest.fn();
  await render(
    <ShopMapCanvas shops={[store, bakery]} onSelectShopFromMap={select} />,
  );

  for (const shop of [store, bakery]) {
    const marker = screen.getByTestId(`shop-marker-${shop.id}`);
    const { latitude, longitude } = shop.referenceLocation;
    expect(marker).toHaveProp("coordinate", { latitude, longitude });
    expect(marker).toHaveProp("title", shop.name);
    expect(marker).toHaveProp("description", "Approved");
    await fireEvent.press(marker);
    expect(select).toHaveBeenLastCalledWith(shop.id);
  }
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
    <ShopMapCanvas shops={[store]} onSelectShopFromMap={jest.fn()} />,
  );
  expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  await user.press(
    screen.getByRole("button", { name: "Recenter map to my location" }),
  );
  expect(Location.getCurrentPositionAsync).toHaveBeenCalledWith({
    accuracy: Location.Accuracy.High,
  });
  const { latitude, longitude } = store.referenceLocation;
  expect(screen.getByTestId(`shop-marker-${store.id}`)).toHaveProp(
    "coordinate",
    { latitude, longitude },
  );
});

it("does not invent a map location for an empty result set", async () => {
  await render(<ShopMapCanvas shops={[]} />);
  expect(screen.queryByTestId("map-view")).not.toBeOnTheScreen();
});
