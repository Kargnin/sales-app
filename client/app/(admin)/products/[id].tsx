import { useState } from "react";
import { Share, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { hasPermission, type Product } from "@sales-app/shared";
import { TabScreen } from "../../../src/components/layout/TabScreen";
import { Text } from "../../../src/components/ui/text";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { LoadError } from "../../../src/components/shared/LoadError";
import { ProductForm } from "../../../src/features/products/ProductForm";
import { ProductConfirmation } from "../../../src/features/products/product-confirmation";
import {
  useProduct,
  useProductTransition,
} from "../../../src/hooks/queries/useProduct";
import { useOnline } from "../../../src/hooks/useOnline";
import { useAuthStore } from "../../../src/stores/authStore";
import { formatCurrency } from "../../../src/lib/format";
import { ApiError } from "../../../src/lib/apiClient";

export default function ProductDetailScreen() {
  const { id, archived } = useLocalSearchParams<{
    id: string;
    archived?: string;
  }>();
  return <Details key={id} id={id} archived={archived === "true"} />;
}

function Details({ id, archived }: { id: string; archived: boolean }) {
  const {
    data: product,
    isPending,
    isFetching,
    error,
    refetch,
  } = useProduct(id, archived);
  const change = useProductTransition(id);
  const online = useOnline();
  const role = useAuthStore((state) => state.user?.role);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState(false);
  // Keep edits and confirmations tied to the version the Admin reviewed.
  const [original, setOriginal] = useState<Product | null>(null);
  const [confirmation, setConfirmation] = useState<Product | null>(null);

  const loadError =
    product === null
      ? "This product is no longer available."
      : product && error
        ? "Couldn’t refresh this product. Showing saved details."
        : error?.message;
  const refreshNotice =
    online &&
    (loadError ? (
      <LoadError message={loadError} onRetry={refetch} retrying={isFetching} />
    ) : product && isFetching ? (
      <Text role="status">Refreshing product…</Text>
    ) : null);

  if (product === null) {
    if (original) setOriginal(null);
    if (confirmation) setConfirmation(null);
  } else if (original) {
    return (
      <>
        <Stack.Screen options={{ title: "Edit Product" }} />
        <ProductForm
          original={original}
          changed={original.version !== product?.version}
          refreshNotice={refreshNotice}
          onSaved={() => setOriginal(null)}
          onCancel={() => setOriginal(null)}
        />
      </>
    );
  }

  async function share(item: Product) {
    setSharing(true);
    setShareError(false);
    try {
      await Share.share({
        message: `${item.name} · ${formatCurrency(item.sellingPrice)}`,
      });
    } catch {
      setShareError(true);
    } finally {
      setSharing(false);
    }
  }

  const disabled = !online || !!error || isFetching || change.isPending;
  const conflict =
    change.error instanceof ApiError &&
    change.error.status === 409 &&
    change.error.current !== undefined;
  const changed = confirmation && confirmation.version !== product?.version;
  const confirming = confirmation && !changed && !conflict;
  return (
    <TabScreen contentClassName="w-full max-w-xl self-center p-4 gap-4">
      <Stack.Screen options={{ title: "Product Details" }} />
      {online && isPending && (
        <View
          accessible
          accessibilityLabel="Loading product"
          className="bg-stone-border rounded-10 h-32"
        />
      )}
      {!online ? (
        <Text role="alert">
          {product
            ? "You’re offline. Showing saved product details."
            : "Reconnect to load this product."}
        </Text>
      ) : (
        !confirming && refreshNotice
      )}
      {product && role && (
        <>
          {(conflict || (changed && !change.isPending)) && (
            <Text role="alert">
              This product changed. Check the latest details before continuing.
            </Text>
          )}
          <Card className="gap-2">
            <Text role="heading" variant="heading" color="charcoal">
              {product.name}
            </Text>
            <Text>Selling price</Text>
            <Text variant="display" color="midnight">
              {formatCurrency(product.sellingPrice)}
            </Text>
            {product.archivedAt && (
              <>
                <Text variant="label-medium" color="charcoal">
                  Archived
                </Text>
                <Text>Restore this product to use it in new orders.</Text>
              </>
            )}
          </Card>
          {!product.archivedAt && hasPermission(role, "products:edit") && (
            <Button
              disabled={disabled}
              onPress={() => {
                change.reset();
                setOriginal(product);
              }}
            >
              Edit Product
            </Button>
          )}
          {process.env.EXPO_OS !== "web" && !product.archivedAt && (
            <Button
              variant="secondary"
              disabled={disabled}
              loading={sharing}
              onPress={() => share(product)}
            >
              Share Product
            </Button>
          )}
          {shareError && (
            <Text accessibilityRole="alert">
              Couldn’t share this product. Try again.
            </Text>
          )}
          {hasPermission(
            role,
            product.archivedAt ? "products:restore" : "products:archive",
          ) && (
            <Button
              disabled={disabled}
              variant={product.archivedAt ? "primary" : "secondary"}
              onPress={() => {
                change.reset();
                setConfirmation(product);
              }}
            >
              {product.archivedAt ? "Restore product" : "Archive product"}
            </Button>
          )}
          {confirming && (
            <ProductConfirmation
              product={confirmation}
              disabled={disabled}
              pending={change.isPending}
              refreshNotice={refreshNotice}
              error={
                !online ? "Reconnect before continuing." : change.error?.message
              }
              onCancel={() => setConfirmation(null)}
              onConfirm={() =>
                change.mutate(
                  {
                    action: confirmation.archivedAt ? "restore" : "archive",
                    expectedVersion: confirmation.version,
                  },
                  {
                    onSuccess: (current) => {
                      setConfirmation(null);
                      router.setParams({
                        archived: current.archivedAt ? "true" : undefined,
                      });
                    },
                  },
                )
              }
            />
          )}
        </>
      )}
    </TabScreen>
  );
}
