import { useState } from "react";
import { FlatList, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "../../../src/components/ui/text";
import { Button } from "../../../src/components/ui/button";
import { LoadError } from "../../../src/components/shared/LoadError";
import {
  useCursorPages,
  useListSearch,
} from "../../../src/hooks/useCursorPages";
import { PageControls } from "../../../src/components/shared/PageControls";
import { usePrefetchProduct } from "../../../src/hooks/queries/useProduct";
import { useProducts } from "../../../src/hooks/queries/useProducts";
import { ProductCard } from "../../../src/features/products/ProductCard";
import {
  FilterToolbar,
  type FilterOption,
} from "../../../src/components/shared/FilterToolbar";
import { AccessDenied } from "../../../src/components/layout/route-guard";
import { ApiError } from "../../../src/lib/apiClient";

type Sort = "name_asc" | "name_desc";
const sortOptions: FilterOption<Sort>[] = [
  { key: "name_asc", label: "Name (A-Z)" },
  { key: "name_desc", label: "Name (Z-A)" },
];

export default function ProductCatalogScreen() {
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const columns = Math.max(
    1,
    Math.min(4, Math.floor(width / (175 * fontScale))),
  );
  const prefetch = usePrefetchProduct();
  const pages = useCursorPages();
  const { input, setInput, search } = useListSearch(pages.reset);
  const [sort, setSort] = useState<Sort>("name_asc");
  const [includeArchived, setIncludeArchived] = useState(false);
  const { data, isPending, error, refetch, isRefetching } = useProducts({
    ...pages.position,
    search,
    sort: sort === "name_desc" ? sort : undefined,
    includeArchived: includeArchived ? "true" : undefined,
  });
  if (error instanceof ApiError && error.status === 403)
    return <AccessDenied />;

  return (
    <View className="flex-1 bg-canvas">
      <View className="flex-1 w-full max-w-5xl self-center">
        <FilterToolbar
          searchPlaceholder="Search products by name"
          searchMaxLength={120}
          search={input}
          onSearchChange={setInput}
          sortOptions={sortOptions}
          sort={sort}
          onSortChange={(value) => {
            pages.reset();
            setSort(value);
          }}
          includeArchived={includeArchived}
          onIncludeArchivedChange={(value) => {
            pages.reset();
            setIncludeArchived(value);
          }}
        />
        <View className="flex-row flex-wrap gap-3 items-center justify-between px-4 pb-2">
          <Text
            variant="label-medium"
            className="flex-1"
            accessibilityLiveRegion="polite"
          >
            {data &&
              `${data.pagination.totalCount} ${data.pagination.totalCount === 1 ? "product" : "products"}`}
            {includeArchived && " · Including archived"}
            {sort === "name_desc" && " · Z–A"}
          </Text>
          <Button
            className="px-4"
            onPress={() => router.push("/(admin)/products/new")}
          >
            Add Product
          </Button>
        </View>
        <FlatList
          key={`${columns}-${pages.cursor}-${search}-${sort}-${includeArchived}`}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: 10,
            paddingBottom: insets.bottom + 80,
          }}
          numColumns={columns}
          data={data?.products}
          keyExtractor={(item) => item.id}
          refreshing={isRefetching}
          onRefresh={refetch}
          ListHeaderComponent={
            error && (
              <LoadError
                message={
                  data
                    ? "Couldn’t refresh the catalog. Showing saved products."
                    : error.message
                }
                onRetry={refetch}
              />
            )
          }
          ListEmptyComponent={
            isPending ? (
              <View
                accessible
                accessibilityLabel="Loading products"
                className="gap-3 px-1.5"
              >
                <View className="h-24 bg-stone-border rounded-10" />
                <View className="h-24 bg-stone-border rounded-10" />
              </View>
            ) : data ? (
              <Text className="p-4 text-center">
                {pages.cursor
                  ? "No more products. Go back to the previous page."
                  : search
                    ? "No products start with that name."
                    : includeArchived
                      ? "No products yet. Add your first product."
                      : "No active products. Add a product or include archived products in filters."}
              </Text>
            ) : null
          }
          renderItem={({ item }) => (
            <View style={{ width: `${100 / columns}%` }}>
              <ProductCard
                product={item}
                onIntent={() => prefetch(item)}
                onPress={() =>
                  router.push({
                    pathname: "/(admin)/products/[id]",
                    params: {
                      id: item.id,
                      ...(item.archivedAt && { archived: "true" }),
                    },
                  })
                }
              />
            </View>
          )}
          ListFooterComponent={
            (data || error) && (
              <View className="px-1.5 pt-3">
                <PageControls pagination={data?.pagination} pages={pages} />
              </View>
            )
          }
        />
      </View>
    </View>
  );
}
