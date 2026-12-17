import { useState, useMemo, useRef, useCallback } from "react";
import { View, TextInput, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  BottomSheetModal,
  BottomSheetBackdrop,
  BottomSheetView,
} from "@gorhom/bottom-sheet";
import { ReduceMotion, useReducedMotion } from "react-native-reanimated";
import { Text } from "../ui/text";

export interface FilterOption<K extends string> {
  key: K;
  label: string;
}

export interface SortOption<T> {
  key: string;
  label: string;
  compare: (a: T, b: T) => number;
}

interface FilterToolbarProps<T, K extends string> {
  data: T[];
  searchPlaceholder?: string;
  search: string;
  onSearchChange: (value: string) => void;
  searchMaxLength: number;
  filterOptions: FilterOption<K>[];
  activeFilter?: K;
  onFilterChange: (value?: K) => void;
  sortOptions?: SortOption<T>[];
  defaultSortKey?: string;
  children: (filteredSorted: T[]) => React.ReactNode;
}

function SectionLabel({ children }: { children: string }) {
  return (
    <Text
      variant="label-medium"
      color="charcoal"
      className="mb-2 font-semibold"
    >
      {children}
    </Text>
  );
}

export function FilterToolbar<T, K extends string>({
  data,
  searchPlaceholder = "Search...",
  search,
  onSearchChange,
  searchMaxLength,
  filterOptions,
  sortOptions,
  activeFilter,
  onFilterChange,
  defaultSortKey,
  children,
}: FilterToolbarProps<T, K>) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const sheetRef = useRef<BottomSheetModal>(null);

  const [activeSort, setActiveSort] = useState<string>(
    defaultSortKey ?? sortOptions?.[0]?.key ?? "",
  );

  const snapPoints = useMemo(() => ["50%"], []);

  const defaultSort = defaultSortKey ?? sortOptions?.[0]?.key ?? "";
  const hasActiveFilter = !!activeFilter;
  const hasNonDefaultSort = activeSort !== defaultSort && activeSort !== "";
  const hasOptions =
    (filterOptions && filterOptions.length > 0) ||
    (sortOptions && sortOptions.length > 1);
  const filterBadge = hasActiveFilter || hasNonDefaultSort;

  // Toggle or deselect sort option (tapping an active sort option deselects it)
  const handleSortPress = useCallback(
    (key: string) => {
      setActiveSort((prev) => (prev === key ? defaultSort : key));
    },
    [defaultSort],
  );

  // Search and approval filters run on the server. Sorting is explicitly
  // scoped to this page and never changes the continuation boundary.
  const result = useMemo(() => {
    const sort = sortOptions?.find((option) => option.key === activeSort);
    return sort ? [...data].sort(sort.compare) : data;
  }, [data, activeSort, sortOptions]);

  const allFilterPills = [{ key: undefined, label: "All" }, ...filterOptions];

  const openSheet = useCallback(() => {
    sheetRef.current?.present();
  }, []);

  const closeSheet = useCallback(() => {
    sheetRef.current?.dismiss();
  }, []);

  return (
    <>
      {/* Search Bar */}
      <View className="px-4 pt-4 pb-3">
        <View className="flex-row items-center bg-surface border border-stone-border rounded-10 pl-4 pr-1 py-1 gap-2 shadow-sm">
          <Ionicons name="search-outline" size={18} color="#848281" />
          <TextInput
            placeholder={searchPlaceholder}
            placeholderTextColor="#848281"
            value={search}
            onChangeText={onSearchChange}
            maxLength={searchMaxLength}
            className="flex-1 min-h-[48px] font-body text-[15px] text-charcoal"
            accessibilityLabel={searchPlaceholder}
            autoCorrect={false}
          />
          {search.length > 0 && (
            <TouchableOpacity
              onPress={() => onSearchChange("")}
              className="h-[48px] w-[48px] items-center justify-center"
              accessibilityLabel="Clear search"
              accessibilityRole="button"
            >
              <Ionicons name="close-circle" size={18} color="#848281" />
            </TouchableOpacity>
          )}
          {hasOptions && (
            <TouchableOpacity
              onPress={openSheet}
              testID="filter-funnel-button"
              className="relative h-[48px] w-[48px] items-center justify-center"
              accessibilityLabel="Filter and sort options"
              accessibilityRole="button"
            >
              <Ionicons
                name="funnel-outline"
                size={20}
                color={filterBadge ? "#ff3e00" : "#848281"}
              />
              {filterBadge && (
                <View
                  testID="filter-badge-dot"
                  className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-ember-orange border border-surface"
                />
              )}
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Filter / Sort Bottom Sheet Modal */}
      <BottomSheetModal
        ref={sheetRef}
        snapPoints={snapPoints}
        enablePanDownToClose
        bottomInset={insets.bottom + 16}
        handleIndicatorStyle={{
          width: 40,
          height: 4,
          borderRadius: 2,
          backgroundColor: "#d1cfce",
        }}
        backgroundStyle={{
          backgroundColor: "#faf9f7",
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
        }}
        backdropComponent={(props) => (
          <BottomSheetBackdrop
            {...props}
            appearsOnIndex={0}
            disappearsOnIndex={-1}
            pressBehavior="close"
          />
        )}
        overrideReduceMotion={
          reducedMotion ? ReduceMotion.Always : ReduceMotion.Never
        }
      >
        <BottomSheetView className="px-5 pb-6">
          {/* Filter Section */}
          {allFilterPills.length > 1 && (
            <View className="mb-5">
              <SectionLabel>Filter by Status</SectionLabel>
              <View className="flex-row flex-wrap gap-2">
                {allFilterPills.map((opt) => (
                  <TouchableOpacity
                    key={opt.key ?? "all"}
                    onPress={() =>
                      onFilterChange(
                        activeFilter === opt.key ? undefined : opt.key,
                      )
                    }
                    className={`px-4 py-2 min-h-[48px] justify-center rounded-full border ${
                      activeFilter === opt.key
                        ? "bg-midnight border-midnight shadow-sm"
                        : "bg-surface border-stone-border"
                    }`}
                    accessibilityLabel={`Filter ${opt.label}`}
                    accessibilityRole="button"
                  >
                    <Text
                      variant="caption"
                      color={activeFilter === opt.key ? "surface" : "graphite"}
                      className="font-medium"
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* Sort Section */}
          {sortOptions && sortOptions.length > 1 && (
            <View className="mb-6">
              <SectionLabel>Sort this page by</SectionLabel>
              <View className="flex-row flex-wrap gap-2">
                {sortOptions.map((opt) => (
                  <TouchableOpacity
                    key={opt.key}
                    onPress={() => handleSortPress(opt.key)}
                    className={`px-4 py-2 min-h-[48px] justify-center rounded-full border ${
                      activeSort === opt.key
                        ? "bg-midnight border-midnight shadow-sm"
                        : "bg-surface border-stone-border"
                    }`}
                    accessibilityLabel={`Sort by ${opt.label}`}
                    accessibilityRole="button"
                  >
                    <Text
                      variant="caption"
                      color={activeSort === opt.key ? "surface" : "graphite"}
                      className="font-medium"
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {/* Apply / Done */}
          <TouchableOpacity
            onPress={closeSheet}
            className="bg-midnight min-h-[48px] justify-center rounded-full py-3.5 items-center shadow-md"
            accessibilityLabel="Apply filters"
            accessibilityRole="button"
          >
            <Text
              variant="label-medium"
              color="surface"
              className="font-semibold"
            >
              Done
            </Text>
          </TouchableOpacity>
        </BottomSheetView>
      </BottomSheetModal>

      {children(result)}
    </>
  );
}
