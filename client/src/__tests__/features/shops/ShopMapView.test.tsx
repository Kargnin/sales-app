import {
  render,
  screen,
  userEvent,
  fireEvent,
} from "@testing-library/react-native";
import { ShopMapView } from "../../../features/shops/ShopMapView";
import { store, bakery } from "../../../test/shop-fixtures";

it("keeps the drawer selection in sync with the native map", async () => {
  const user = userEvent.setup();
  const open = jest.fn();
  await render(<ShopMapView shops={[store, bakery]} onShopPress={open} />);
  const first = screen.getByRole("button", {
    name: "Show Shree General Store on map",
  });
  const second = screen.getByRole("button", {
    name: "Show Corner Bakery on map",
  });
  expect(first).toBeSelected();
  await user.press(second);
  expect(second).toBeSelected();
  expect(first).not.toBeSelected();
  await fireEvent.press(screen.getByTestId(`shop-marker-${store.id}`));
  expect(first).toBeSelected();
  await user.press(
    screen.getByRole("button", { name: "View details for Corner Bakery" }),
  );
  expect(open).toHaveBeenCalledWith(bakery);
});

it("shows only the shops in the current region in the drawer", async () => {
  await render(<ShopMapView shops={[store, bakery]} onShopPress={jest.fn()} />);
  await fireEvent(screen.getByTestId("map-view"), "regionChangeComplete", {
    latitude: 19.12,
    longitude: 72.85,
    latitudeDelta: 0.05,
    longitudeDelta: 0.05,
  });
  expect(screen.getByText(store.name)).toBeOnTheScreen();
  expect(screen.queryByText(bakery.name)).not.toBeOnTheScreen();
});
