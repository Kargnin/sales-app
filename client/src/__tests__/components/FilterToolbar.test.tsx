import { useState } from "react";
import { render, screen, userEvent } from "@testing-library/react-native";
import { FilterToolbar } from "../../components/shared/FilterToolbar";

function Toolbar() {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<string>();
  const [sort, setSort] = useState("name_asc");
  const [archived, setArchived] = useState(false);
  return (
    <FilterToolbar
      searchPlaceholder="Search items..."
      search={search}
      searchMaxLength={120}
      onSearchChange={setSearch}
      activeFilter={filter}
      onFilterChange={setFilter}
      filterOptions={[{ key: "fruit", label: "Fruit" }]}
      sortOptions={[
        { key: "name_asc", label: "Name (A-Z)" },
        { key: "name_desc", label: "Name (Z-A)" },
      ]}
      sort={sort}
      onSortChange={setSort}
      includeArchived={archived}
      onIncludeArchivedChange={setArchived}
    />
  );
}

it("edits and clears the query", async () => {
  const user = userEvent.setup();
  await render(<Toolbar />);
  const field = screen.getByLabelText("Search items...");
  await user.type(field, "App");
  expect(field).toHaveDisplayValue("App");
  await user.press(screen.getByRole("button", { name: "Clear search" }));
  expect(field).toHaveDisplayValue("");
});

it("indicates non-default filters and sort order", async () => {
  const user = userEvent.setup();
  await render(<Toolbar />);
  const button = (name: string) => screen.getByRole("button", { name });
  const filters = button("Filter and sort options");
  expect(filters).not.toBeSelected();
  await user.press(filters);
  const fruit = button("Filter Fruit");
  await user.press(fruit);
  expect(fruit).toBeSelected();
  await user.press(fruit);
  expect(button("Filter All")).toBeSelected();
  await user.press(button("Include archived"));
  expect(button("Include archived")).toBeSelected();
  await user.press(button("Include archived"));
  await user.press(button("Sort by Name (Z-A)"));
  await user.press(button("Apply filters"));
  expect(filters).toBeSelected();
  await user.press(filters);
  await user.press(button("Sort by Name (A-Z)"));
  await user.press(button("Apply filters"));
  expect(filters).not.toBeSelected();
});
