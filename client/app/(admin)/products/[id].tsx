import { useState } from "react";
import { Share, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { hasPermission, type Product } from "@sales-app/shared";
import { TabScreen } from "../../../src/components/layout/TabScreen";
import { Text } from "../../../src/components/ui/text";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { LoadError } from "../../../src/components/shared/LoadError";
import { ProductForm } from "../../../src/features/products/ProductForm";
import { useProduct } from "../../../src/hooks/queries/useProduct";
import { useAuthStore } from "../../../src/stores/authStore";
import { formatCurrency } from "../../../src/lib/format";

export default function ProductDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: product, isPending, error, refetch } = useProduct(id);
  const canEdit = useAuthStore(
    (state) => state.user && hasPermission(state.user.role, "products:edit"),
  );
  const [shareError, setShareError] = useState(false);
  // The version must stay fixed to the values the Admin started editing.
  const [original, setOriginal] = useState<Product | null>(null);

  // A transient refresh failure keeps the cached Product and open draft.
  // A confirmed denial must also discard the editor's original revision.
  if (original && product === null) {
    setOriginal(null);
  } else if (original) {
    return (
      <>
        <Stack.Screen options={{ title: "Edit Product" }} />
        <ProductForm
          original={original}
          onSaved={() => setOriginal(null)}
          onCancel={() => setOriginal(null)}
        />
      </>
    );
  }

  async function share(item: Product) {
    setShareError(false);
    try {
      await Share.share({
        message: `${item.name} · ${formatCurrency(item.sellingPrice)}`,
      });
    } catch {
      setShareError(true);
    }
  }

  return (
    <TabScreen contentClassName="w-full max-w-xl self-center p-4 gap-4">
      <Stack.Screen options={{ title: "Product Details" }} />
      {isPending && (
        <View
          accessibilityLabel="Loading product"
          className="bg-stone-border rounded-10 h-32"
        />
      )}
      {product === null ? (
        <LoadError
          message="This product is no longer available."
          onRetry={refetch}
        />
      ) : (
        error && (
          <LoadError
            message={
              product
                ? "Couldn’t refresh this product. Showing saved details."
                : error.message
            }
            onRetry={refetch}
          />
        )
      )}
      {product && (
        <>
          <Card className="gap-2">
            <Text variant="heading" color="charcoal">
              {product.name}
            </Text>
            <Text>Selling price</Text>
            <Text variant="display" color="midnight">
              {formatCurrency(product.sellingPrice)}
            </Text>
            {product.archivedAt && <Text variant="label-medium">Archived</Text>}
          </Card>
          {canEdit && !product.archivedAt && (
            <Button onPress={() => setOriginal(product)}>Edit Product</Button>
          )}
          {process.env.EXPO_OS !== "web" && (
            <Button variant="secondary" onPress={() => share(product)}>
              Share Product
            </Button>
          )}
          {shareError && (
            <Text accessibilityRole="alert">
              Couldn’t share this product. Try again.
            </Text>
          )}
        </>
      )}
    </TabScreen>
  );
}
