import { useState, type ReactNode } from "react";
import { Keyboard, Modal, ScrollView, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useThemeColor } from "../ui/use-theme-color";
import { Text } from "../ui/text";
import { Button } from "../ui/button";

export interface FilterOption<K extends string> {
  key: K;
  label: string;
}

export type NameSort = "name_asc" | "name_desc";
const nameOptions: FilterOption<NameSort>[] = [
  { key: "name_asc", label: "Name (A-Z)" },
  { key: "name_desc", label: "Name (Z-A)" },
];

interface SearchProps {
  searchPlaceholder: string;
  search: string;
  onSearchChange: (value: string) => void;
  searchMaxLength: number;
  children?: ReactNode;
}

interface FilterToolbarProps<K extends string> extends SearchProps {
  filterOptions?: FilterOption<K>[];
  activeFilter?: K;
  onFilterChange?: (value?: K) => void;
  sort: NameSort;
  onSortChange?: (value: NameSort) => void;
  includeArchived?: boolean;
  onIncludeArchivedChange?: (include: boolean) => void;
}

// The list owns its filter controls. Search, clear and the accessible filter
// dialog work the same way across the catalog, shops and orders.
export function ListToolbar({
  searchPlaceholder,
  search,
  onSearchChange,
  searchMaxLength,
  filters,
  filterLabel,
  active,
  children,
}: SearchProps & { filters: ReactNode; filterLabel: string; active: boolean }) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <View className="px-4 py-3">
      <View className="flex-row items-center bg-surface border border-ash rounded-10 pl-4 pr-1 py-1 gap-1">
        <Ionicons name="search-outline" size={18} />
        <TextInput
          placeholderTextColor={useThemeColor("graphite")}
          placeholder={searchPlaceholder}
          value={search}
          onChangeText={onSearchChange}
          maxLength={searchMaxLength}
          className="flex-1 min-w-0 min-h-[48px] font-body text-[15px] text-charcoal"
          accessibilityLabel={searchPlaceholder}
          autoCorrect={false}
          returnKeyType="search"
        />
        {search.length > 0 && (
          <Button
            onPress={() => onSearchChange("")}
            variant="secondary"
            className="w-[48px] px-0 bg-surface"
            accessibilityLabel="Clear search"
          >
            <Ionicons name="close-circle" size={18} />
          </Button>
        )}
        {filters && (
          <Button
            onPress={() => {
              Keyboard.dismiss();
              setOpen(true);
            }}
            className="w-[48px] px-0 bg-surface"
            accessibilityLabel={filterLabel}
            accessibilityState={{ expanded: open, selected: active }}
          >
            <Ionicons name={active ? "funnel" : "funnel-outline"} size={20} />
            {active && (
              <View
                testID="filter-badge-dot"
                className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-ember-orange border border-surface"
              />
            )}
          </Button>
        )}
        {children}
      </View>
      <Modal visible={open} transparent onRequestClose={close}>
        <View
          className="flex-1 justify-center bg-midnight/40 px-4"
          style={{
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 16,
          }}
        >
          <View className="shrink bg-canvas rounded-10 w-full max-w-md self-center">
            <ScrollView
              contentContainerStyle={{ padding: 20, gap: 12 }}
              keyboardShouldPersistTaps="handled"
            >
              {filters}
            </ScrollView>
            <Button
              className="mx-5 mb-5"
              onPress={close}
              accessibilityLabel="Apply filters"
            >
              Done
            </Button>
          </View>
        </View>
      </Modal>
    </View>
  );
}

export function FilterToolbar<K extends string>({
  filterOptions,
  activeFilter,
  onFilterChange,
  sort,
  onSortChange,
  includeArchived,
  onIncludeArchivedChange,
  ...search
}: FilterToolbarProps<K>) {
  return (
    <ListToolbar
      {...search}
      active={
        !!activeFilter ||
        (!!onSortChange && sort !== "name_asc") ||
        !!includeArchived
      }
      filterLabel={onSortChange ? "Filter and sort options" : "Filter shops"}
      filters={
        (filterOptions || onIncludeArchivedChange || onSortChange) && (
          <>
            {filterOptions && onFilterChange && (
              <>
                <Text role="heading" variant="heading-sm">
                  Filter by approval
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {[{ key: undefined, label: "All" }, ...filterOptions].map(
                    ({ key, label }) => (
                      <Button
                        key={key ?? "all"}
                        variant={activeFilter === key ? "primary" : "secondary"}
                        accessibilityLabel={`Filter ${label}`}
                        accessibilityState={{ selected: activeFilter === key }}
                        onPress={() =>
                          onFilterChange(activeFilter === key ? undefined : key)
                        }
                        className="px-4"
                      >
                        {label}
                      </Button>
                    ),
                  )}
                </View>
              </>
            )}
            {onIncludeArchivedChange && (
              <Button
                variant={includeArchived ? "primary" : "secondary"}
                accessibilityState={{ selected: includeArchived }}
                onPress={() => onIncludeArchivedChange(!includeArchived)}
                className="self-start px-4"
              >
                Include archived
              </Button>
            )}
            {onSortChange && (
              <>
                <Text role="heading" variant="heading-sm">
                  Sort by
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {nameOptions.map(({ key, label }) => (
                    <Button
                      key={key}
                      onPress={() => onSortChange(key)}
                      variant={sort === key ? "primary" : "secondary"}
                      accessibilityLabel={`Sort by ${label}`}
                      accessibilityState={{ selected: sort === key }}
                      className="px-4"
                    >
                      {label}
                    </Button>
                  ))}
                </View>
              </>
            )}
          </>
        )
      }
    />
  );
}
