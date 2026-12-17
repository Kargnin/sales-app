import { useEffect, useRef, useState, type ReactNode } from "react";
import { FlatList, Pressable, TextInput, View } from "react-native";
import { useIsFocused } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import {
  isAvailableShop,
  orderItemInputSchema,
  type OrderDraft,
  type Pagination,
  type Product,
  type Shop,
} from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { useThemeColor } from "../../components/ui/use-theme-color";
import { LoadError } from "../../components/shared/LoadError";
import { PageControls } from "../../components/shared/PageControls";
import { useCursorPages, useListSearch } from "../../hooks/useCursorPages";
import { useShops } from "../../hooks/queries/useShops";
import { useProducts } from "../../hooks/queries/useProducts";
import { useOnline } from "../../hooks/useOnline";
import { formatCurrency } from "../../lib/format";
import { ApiError } from "../../lib/apiClient";

function useSelectionSearch() {
  const pages = useCursorPages();
  return { pages, ...useListSearch(pages.reset) };
}

function SelectionList<T extends { id: string }>({
  kind,
  controls,
  query,
  entries,
  render,
  header,
}: {
  kind: "shops" | "products";
  controls: ReturnType<typeof useSelectionSearch>;
  query: {
    data?: { pagination: Pagination };
    isPending: boolean;
    isFetching: boolean;
    error: Error | null;
    refetch: () => void;
  };
  entries?: T[];
  render: (item: T) => ReactNode;
  header?: ReactNode;
}) {
  const { pages, input, setInput, search } = controls;
  const { data, isPending, isFetching, error, refetch } = query;
  const online = useOnline();
  const list = useRef<FlatList<T>>(null);
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [pages.cursor, search]);

  const denied = error instanceof ApiError && error.status === 403;
  return (
    <FlatList
      ref={list}
      data={denied ? [] : entries}
      keyExtractor={(item) => item.id}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 16, gap: 12 }}
      ListHeaderComponent={
        <View className="gap-3">
          {header}
          <View className="flex-row items-center gap-3 pl-4 pr-1 rounded-10 border border-ash bg-surface">
            <Ionicons name="search-outline" size={20} />
            <TextInput
              accessibilityLabel={`Search ${kind} by name`}
              placeholder={`Search ${kind} by name`}
              placeholderTextColor={useThemeColor("graphite")}
              className="min-h-[48px] min-w-0 flex-1 font-body text-[15px] text-charcoal"
              value={input}
              onChangeText={setInput}
              autoCorrect={false}
              returnKeyType="search"
              maxLength={kind === "shops" ? 160 : 120}
            />
            {input.length > 0 && (
              <Button
                variant="secondary"
                className="w-[48px] bg-surface px-0"
                accessibilityLabel="Clear search"
                onPress={() => setInput("")}
              >
                <Ionicons name="close-circle" size={20} />
              </Button>
            )}
          </View>
          {denied ? (
            <Text role="alert">{`You don’t have access to these ${kind}.`}</Text>
          ) : !online ? (
            <Text role="alert">
              {entries?.length
                ? `You’re offline. Showing saved ${kind}.`
                : data
                  ? `You’re offline. Reconnect to refresh ${kind}.`
                  : `Reconnect to load ${kind}.`}
            </Text>
          ) : error ? (
            <LoadError
              message={
                entries?.length
                  ? `Couldn’t refresh. Showing saved ${kind}.`
                  : error.message
              }
              onRetry={refetch}
              retrying={isFetching}
            />
          ) : data && isFetching ? (
            <Text role="status">{`Refreshing ${kind}…`}</Text>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        isPending && online ? (
          <View
            accessible
            accessibilityLabel={`Loading ${kind}`}
            className="gap-3"
          >
            <View className="h-20 rounded-10 bg-stone-border" />
            <View className="h-20 rounded-10 bg-stone-border" />
          </View>
        ) : data && online && !error && !isFetching ? (
          <Text className="p-4 text-center">
            {search
              ? `No ${kind} start with that name. Try a different search.`
              : kind === "shops"
                ? "No approved shops are available for orders."
                : "No active products. Add a product to the catalog first."}
          </Text>
        ) : null
      }
      renderItem={({ item }) => <>{render(item)}</>}
      ListFooterComponent={
        denied ? null : (
          <PageControls pages={pages} pagination={data?.pagination} />
        )
      }
    />
  );
}

export function OrderShops({
  tenantId,
  onSelect,
  header,
}: {
  tenantId: string;
  onSelect: (shopId: string) => void;
  header?: ReactNode;
}) {
  const controls = useSelectionSearch();
  const query = useShops(
    {
      ...controls.pages.position,
      approvalStatus: "approved",
      search: controls.search,
    },
    { enabled: useIsFocused(), staleTime: 0 },
  );
  return (
    <SelectionList<Shop>
      kind="shops"
      controls={controls}
      query={query}
      header={header}
      entries={query.data?.shops.filter(
        (shop) => shop.tenantId === tenantId && isAvailableShop(shop),
      )}
      render={(shop) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Select ${shop.name}, ${shop.primaryPhone}`}
          className="flex-row items-center gap-3 p-4 rounded-10 border border-stone-border bg-surface active:opacity-70"
          onPress={() => onSelect(shop.id)}
        >
          <View className="w-12 h-12 items-center justify-center rounded-full bg-stone-border">
            <Ionicons name="storefront-outline" size={22} />
          </View>
          <View className="flex-1 gap-1">
            <Text color="midnight" variant="heading-sm">
              {shop.name}
            </Text>
            <Text>{shop.primaryPhone}</Text>
            {shop.addressLine && <Text>{shop.addressLine}</Text>}
          </View>
          <Ionicons name="chevron-forward" size={20} />
        </Pressable>
      )}
    />
  );
}

export function Quantity({
  name,
  value,
  onChange,
  disabled,
}: {
  name: string;
  value: number;
  onChange: (quantity: number) => void;
  disabled: boolean;
}) {
  const [invalid, setInvalid] = useState(false);
  function update(text: string) {
    const valid =
      /^\d*$/.test(text) &&
      (Number(text) === 0 ||
        orderItemInputSchema.shape.quantity.safeParse(Number(text)).success);
    setInvalid(!valid);
    if (valid) onChange(Number(text));
  }
  return (
    <View className="gap-1">
      <View className="flex-row items-center rounded-pill bg-surface-recessed border border-ash">
        <Button
          variant="secondary"
          className="w-[48px] px-0 bg-transparent"
          disabled={disabled || !value}
          accessibilityLabel={`Decrease ${name}`}
          onPress={() => update(String(value - 1))}
        >
          <Ionicons name="remove" size={20} />
        </Button>
        <TextInput
          accessibilityLabel={`Quantity for ${name}`}
          editable={!disabled}
          selectTextOnFocus
          keyboardType="number-pad"
          returnKeyType="done"
          textAlign="center"
          className="w-14 min-h-[48px] text-midnight font-body-semibold text-[16px]"
          value={value ? String(value) : ""}
          placeholder="0"
          placeholderTextColor={useThemeColor("graphite")}
          onChangeText={update}
        />
        <Button
          variant="secondary"
          className="w-[48px] px-0 bg-transparent"
          accessibilityLabel={`Increase ${name}`}
          disabled={disabled}
          onPress={() => update(String(value + 1))}
        >
          <Ionicons name="add" size={20} />
        </Button>
      </View>
      {invalid && (
        <Text role="alert" accessibilityLiveRegion="polite">
          Use whole numbers up to 2,147,483,647.
        </Text>
      )}
    </View>
  );
}

export function OrderProducts({
  header,
  items,
  onChange,
  disabled,
}: {
  header: ReactNode;
  items: OrderDraft["items"];
  onChange: (product: Product, quantity: number) => void;
  disabled: boolean;
}) {
  const controls = useSelectionSearch();
  const query = useProducts({
    ...controls.pages.position,
    search: controls.search,
  });
  return (
    <SelectionList<Product>
      kind="products"
      controls={controls}
      query={query}
      header={header}
      entries={query.data?.products}
      render={(product) => (
        <View className="flex-row flex-wrap gap-2 items-center justify-between rounded-10 border border-stone-border bg-surface p-3">
          <View className="flex-1 min-w-28 gap-1">
            <Text variant="label-medium" color="midnight">
              {product.name}
            </Text>
            <Text>{formatCurrency(product.sellingPrice)}</Text>
          </View>
          <Quantity
            name={product.name}
            disabled={disabled}
            value={
              items.find((item) => item.productId === product.id)?.quantity ?? 0
            }
            onChange={(quantity) => onChange(product, quantity)}
          />
        </View>
      )}
    />
  );
}
