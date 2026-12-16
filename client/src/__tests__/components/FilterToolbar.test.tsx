import { useState } from "react";
import { Text } from "react-native";
import { render, screen, userEvent } from "@testing-library/react-native";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import {
  FilterToolbar,
  type SortOption,
} from "../../components/shared/FilterToolbar";

const sortOptions: SortOption<string>[] = [
  {
    key: "name_asc",
    label: "Name (A-Z)",
    compare: (a, b) => a.localeCompare(b),
  },
  {
    key: "name_desc",
    label: "Name (Z-A)",
    compare: (a, b) => b.localeCompare(a),
  },
];

function Toolbar() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<string>();
  return (
    <BottomSheetModalProvider>
      <FilterToolbar
        data={["Banana", "Apple", "Carrot"]}
        searchPlaceholder="Search items..."
        search={search}
        searchMaxLength={120}
        onSearchChange={setSearch}
        activeFilter={filter}
        onFilterChange={setFilter}
        filterOptions={[{ key: "fruit", label: "Fruit" }]}
        sortOptions={sortOptions}
      >
        {(items) => <Text>{items.join(", ")}</Text>}
      </FilterToolbar>
    </BottomSheetModalProvider>
  );
}

it("keeps the server page intact while editing and clearing the query", async () => {
  const user = userEvent.setup();
  await render(<Toolbar />);
  const field = screen.getByLabelText("Search items...");
  await user.type(field, "App");
  expect(field).toHaveDisplayValue("App");
  expect(screen.getByText("Apple, Banana, Carrot")).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Clear search" }));
  expect(field).toHaveDisplayValue("");
});

it("toggles the selected status and clears the indicator on re-selection", async () => {
  const user = userEvent.setup();
  await render(<Toolbar />);
  expect(screen.queryByTestId("filter-badge-dot")).not.toBeOnTheScreen();
  await user.press(
    screen.getByRole("button", { name: "Filter and sort options" }),
  );
  const filter = screen.getByRole("button", { name: "Filter Fruit" });
  await user.press(filter);
  expect(screen.getByTestId("filter-badge-dot")).toBeOnTheScreen();
  await user.press(filter);
  expect(screen.queryByTestId("filter-badge-dot")).not.toBeOnTheScreen();
});

it("sorts only this page and returns to the default on re-selection", async () => {
  const user = userEvent.setup();
  await render(<Toolbar />);
  await user.press(
    screen.getByRole("button", { name: "Filter and sort options" }),
  );
  const sort = screen.getByRole("button", { name: "Sort by Name (Z-A)" });
  await user.press(sort);
  expect(screen.getByTestId("filter-badge-dot")).toBeOnTheScreen();
  expect(screen.getByText("Carrot, Banana, Apple")).toBeOnTheScreen();
  await user.press(sort);
  expect(screen.queryByTestId("filter-badge-dot")).not.toBeOnTheScreen();
  expect(screen.getByText("Apple, Banana, Carrot")).toBeOnTheScreen();
});
