import { render, screen, userEvent } from "@testing-library/react-native";
import { ShopBottomSheetItem } from "../../../features/shops/components/ShopBottomSheetItem";
import { store } from "../../../test/shop-fixtures";

it("shows the one-line address and approval state", async () => {
  await render(
    <ShopBottomSheetItem
      shop={store}
      onSelect={jest.fn()}
      onShopPress={jest.fn()}
    />,
  );
  expect(screen.getByText(store.name)).toBeOnTheScreen();
  expect(screen.getByText("12 Market Road")).toBeOnTheScreen();
  expect(screen.getByText("Approved")).toBeOnTheScreen();
});

it("opens the same pending shop when an address is absent", async () => {
  const user = userEvent.setup();
  const pending = {
    ...store,
    addressLine: null,
    approvalStatus: "pending_approval",
  } as const;
  const details = jest.fn();
  await render(
    <ShopBottomSheetItem
      shop={pending}
      onSelect={jest.fn()}
      onShopPress={details}
    />,
  );
  expect(screen.getByText("Pending Approval")).toBeOnTheScreen();
  expect(screen.queryByText("Place Order")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: /View details/ }));
  expect(details).toHaveBeenCalledWith(pending);
});
