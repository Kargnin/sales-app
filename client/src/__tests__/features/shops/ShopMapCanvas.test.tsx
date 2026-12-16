import { render, screen, fireEvent } from "@testing-library/react-native";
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
    await fireEvent.press(marker);
    expect(select).toHaveBeenLastCalledWith(shop.id);
  }
});

it("does not invent a map location for an empty result set", async () => {
  await render(<ShopMapCanvas shops={[]} />);
  expect(screen.queryByTestId("map-view")).not.toBeOnTheScreen();
});
