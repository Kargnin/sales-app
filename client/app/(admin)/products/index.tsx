import { useEffect, useState } from "react";
import { FlatList, TextInput, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "../../../src/components/ui/text";
import { Button } from "../../../src/components/ui/button";
import { LoadError } from "../../../src/components/shared/LoadError";
import { PageControls } from "../../../src/components/shared/PageControls";
import { useProducts } from "../../../src/hooks/queries/useProducts";
import { ProductCard } from "../../../src/features/products/ProductCard";

export default function ProductCatalogScreen() {
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const columns = Math.max(
    1,
    Math.min(4, Math.floor(width / (175 * fontScale))),
  );
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const { data, isPending, error, refetch, isRefetching } = useProducts(
    page,
    search,
  );

  useEffect(() => {
    if (input.trim() === search) return;
    const timer = setTimeout(() => {
      setSearch(input.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [input, search]);

  return (
    <View className="flex-1 bg-canvas">
      <View className="flex-row flex-wrap gap-3 items-center p-4">
        <TextInput
          className="flex-1 min-w-40 font-body text-charcoal bg-surface border border-stone-border rounded-10 px-4 min-h-12"
          accessibilityLabel="Search products by name"
          placeholder="Search by name"
          autoCorrect={false}
          maxLength={120}
          value={input}
          onChangeText={setInput}
          returnKeyType="search"
        />
        <Button
          className="px-4"
          onPress={() => router.push("/(admin)/products/new")}
        >
          Add Product
        </Button>
      </View>
      <FlatList
        key={`${columns}-${page}-${search}`}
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
              accessibilityLabel="Loading products"
              className="gap-3 px-1.5"
            >
              <View className="h-24 bg-stone-border rounded-10" />
              <View className="h-24 bg-stone-border rounded-10" />
            </View>
          ) : data ? (
            <Text className="p-4 text-center">
              {search
                ? "No products start with that name."
                : "No products yet. Add your first product."}
            </Text>
          ) : null
        }
        renderItem={({ item }) => (
          <View style={{ width: `${100 / columns}%` }}>
            <ProductCard
              product={item}
              onPress={() => router.push(`/(admin)/products/${item.id}`)}
            />
          </View>
        )}
        ListFooterComponent={
          data && (
            <View className="px-1.5 pt-3">
              <PageControls
                pagination={data.pagination}
                onPageChange={setPage}
              />
            </View>
          )
        }
      />
    </View>
  );
}
