import { useState, type ComponentProps } from "react";
import {
  render,
  screen,
  userEvent,
  fireEvent,
} from "@testing-library/react-native";
import { ShopMapView } from "../../../features/shops/ShopMapView";
import { mapItem, store, bakery } from "../../../test/shop-fixtures";

const search = jest.fn();
const open = jest.fn();
const retry = jest.fn();
const area = {
  latitude: 19.19,
  longitude: 72.85,
  latitudeDelta: 0.24,
  longitudeDelta: 0.22,
};

function Explorer(props: Partial<ComponentProps<typeof ShopMapView>>) {
  const [region, setRegion] = useState(area);
  const [selection, setSelection] = useState<string>();
  return (
    <ShopMapView
      seedShops={[store]}
      shops={[mapItem(bakery), mapItem(store)]}
      hasMore={false}
      online
      loading={false}
      error={null}
      onRetry={retry}
      region={region}
      searchedRegion={area}
      onRegionChange={setRegion}
      onCameraChange={jest.fn()}
      onSearchArea={search}
      selectedShopId={selection}
      onSelectShop={setSelection}
      onShopPress={open}
      {...props}
    />
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const layout = (width: number) =>
  fireEvent(screen.getByTestId("shop-map-view"), "layout", {
    nativeEvent: { layout: { width, height: 600 } },
  });

beforeEach(() => jest.clearAllMocks());

it("synchronizes pins, snapped cards and accessible controls without reordering or searching", async () => {
  const user = userEvent.setup();
  await render(<Explorer />);
  await layout(360);
  const first = button("View details for Corner Bakery");
  const second = button("View details for Shree General Store");
  expect(first).toBeSelected();
  expect(button("Previous shop")).toBeDisabled();
  await fireEvent.press(screen.getByTestId(`shop-marker-${store.id}`));
  expect(second).toBeSelected();
  expect(screen.getByText("2 of 2 shops in this area")).toBeVisible();
  expect(screen.getAllByRole("button", { name: /View details/ })[0]).toBe(
    first,
  );
  expect(button("Next shop")).toBeDisabled();
  await user.press(button("Previous shop"));
  expect(first).toBeSelected();
  await user.press(button("Next shop"));
  expect(second).toBeSelected();
  await layout(420);
  const cards = screen.getByTestId("shop-map-cards");
  expect(cards).toHaveProp("snapToInterval", 364);
  await user.scrollTo(cards, { x: 0, momentumX: 0 });
  expect(screen.getByTestId(`shop-marker-${bakery.id}`)).toBeSelected();
  expect(first).toBeSelected();
  await user.press(first);
  expect(open).toHaveBeenCalledWith(bakery.id);
  expect(search).not.toHaveBeenCalled();
});

it("keeps results from the previous area until Search this area is pressed", async () => {
  const user = userEvent.setup();
  await render(<Explorer selectedShopId={store.id} />);
  await layout(360);
  expect(button("View details for Shree General Store")).toBeSelected();
  const next = { ...area, latitude: 20 };
  await fireEvent(
    screen.getByTestId("map-view"),
    "regionChangeComplete",
    next,
    { isGesture: true },
  );
  expect(search).not.toHaveBeenCalled();
  expect(screen.getByText("2 of 2 shops in the previous area")).toBeVisible();
  await user.press(button("Search this area"));
  expect(search).toHaveBeenCalledWith(next);
  await screen.rerender(<Explorer searchedRegion={next} shops={[]} />);
  expect(screen.getByText("No shops in this area")).toBeVisible();
  expect(button("Fit shops")).toBeEnabled();
  expect(screen.queryByTestId("shop-map-cards")).not.toBeOnTheScreen();
  expect(screen.queryByTestId(`shop-marker-${store.id}`)).not.toBeOnTheScreen();
});

it("distinguishes an uncached request, retry and a dense area from an empty result", async () => {
  const user = userEvent.setup();
  await render(<Explorer shops={[]} loading />);
  expect(screen.getByText("Finding shops in this area…")).toBeVisible();
  expect(screen.queryByText("No shops in this area")).not.toBeOnTheScreen();
  await screen.rerender(
    <Explorer shops={[]} error="Couldn’t load shops in this area." />,
  );
  await user.press(button("Retry"));
  expect(retry).toHaveBeenCalledTimes(1);
  const shops = Array.from({ length: 50 }, (_, index) => ({
    ...mapItem(store),
    id: String(index),
  }));
  await screen.rerender(<Explorer shops={shops} hasMore />);
  expect(screen.getByText("1 of 50 shown · Zoom in for more")).toBeVisible();
});

it("retains cached markers with an offline label and no active area actions", async () => {
  await render(
    <Explorer online={false} error="You’re offline. Showing saved shops." />,
  );
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.getByTestId(`shop-marker-${store.id}`)).toBeOnTheScreen();
  expect(button("Fit shops")).toBeDisabled();
  expect(button("Recenter map to my location")).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Retry" })).not.toBeOnTheScreen();
});
