import { render, screen, userEvent } from "@testing-library/react-native";
import { ShopMapItem } from "../../../features/shops/components/ShopMapItem";
import { mapItem, store } from "../../../test/shop-fixtures";

it("shows the number, address and approval state without exposing phone or actions", async () => {
  await render(
    <ShopMapItem
      shop={mapItem(store)}
      position={7}
      selected
      onShopPress={jest.fn()}
    />,
  );
  expect(screen.getByText("7")).toBeOnTheScreen();
  expect(screen.getByText(store.name)).toBeOnTheScreen();
  expect(screen.getByText("12 Market Road")).toBeOnTheScreen();
  expect(screen.getByText("Approved")).toBeOnTheScreen();
  expect(screen.getByRole("button")).toBeSelected();
  expect(screen.queryByText(store.primaryPhone)).not.toBeOnTheScreen();
});

it("opens the same pending shop from one full-card target without an address", async () => {
  const user = userEvent.setup();
  const pending = {
    ...mapItem(store),
    addressLine: null,
    approvalStatus: "pending_approval",
  } as const;
  const details = jest.fn();
  await render(
    <ShopMapItem shop={pending} position={1} selected onShopPress={details} />,
  );
  expect(screen.getByText("Pending Approval")).toBeOnTheScreen();
  expect(screen.queryByText("Place Order")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: /View details/ }));
  expect(details).toHaveBeenCalledWith(pending.id);
});
