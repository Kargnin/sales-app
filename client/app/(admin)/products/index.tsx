import { useState } from "react";
import { FlatList, View } from "react-native";
import { router } from "expo-router";
import { useAdminLayout } from "../../../src/components/layout/use-admin-layout";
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
import { useOnline } from "../../../src/hooks/useOnline";
import { ProductCard } from "../../../src/features/products/ProductCard";
import {
  FilterToolbar,
  type NameSort,
} from "../../../src/components/shared/FilterToolbar";
import { AccessDenied } from "../../../src/components/layout/route-guard";
import { ApiError } from "../../../src/lib/apiClient";

export default function ProductCatalogScreen() {
  const { columns, contentWidth } = useAdminLayout();
  const prefetch = usePrefetchProduct();
  const online = useOnline();
  const pages = useCursorPages();
  const { input, setInput, search } = useListSearch(pages.reset);
  const [sort, setSort] = useState<NameSort>("name_asc");
  const [includeArchived, setIncludeArchived] = useState(false);
  const { data, isPending, error, refetch, isRefetching, isFetching } =
    useProducts({
      ...pages.position,
      search,
      sort: sort === "name_desc" ? sort : undefined,
      includeArchived: includeArchived ? "true" : undefined,
    });
  if (error instanceof ApiError && error.status === 403)
    return <AccessDenied />;
  const showResults =
    data && (data.products.length > 0 || (online && !error && !isFetching));

  return (
    <View className="flex-1 bg-canvas">
      <View className="flex-1 w-full max-w-5xl self-center">
        <FilterToolbar
          searchPlaceholder="Search products by name"
          searchMaxLength={120}
          search={input}
          onSearchChange={setInput}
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
            {showResults &&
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
            paddingBottom: 16,
          }}
          numColumns={columns}
          data={data?.products}
          keyExtractor={(item) => item.id}
          refreshing={online && isRefetching}
          onRefresh={online ? refetch : undefined}
          ListHeaderComponent={
            !online ? (
              <Text role="alert" className="p-2">
                {data?.products.length
                  ? "You’re offline. Showing saved products."
                  : data
                    ? "You’re offline. Reconnect to refresh products."
                    : "Reconnect to load the catalog."}
              </Text>
            ) : error ? (
              <LoadError
                message={
                  data?.products.length
                    ? "Couldn’t refresh the catalog. Showing saved products."
                    : error.message
                }
                onRetry={refetch}
                retrying={isFetching}
              />
            ) : isRefetching && process.env.EXPO_OS === "web" ? (
              <Text role="status">Refreshing catalog…</Text>
            ) : null
          }
          ListEmptyComponent={
            isPending && online ? (
              <View
                accessible
                accessibilityLabel="Loading products"
                className="gap-3 px-1.5"
              >
                <View className="h-24 bg-stone-border rounded-10" />
                <View className="h-24 bg-stone-border rounded-10" />
              </View>
            ) : showResults ? (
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
                compact={(contentWidth - 20) / columns < 225}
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
            data || error || !online ? (
              <View className="px-1.5 pt-3">
                <PageControls pagination={data?.pagination} pages={pages} />
              </View>
            ) : null
          }
        />
      </View>
    </View>
  );
}
