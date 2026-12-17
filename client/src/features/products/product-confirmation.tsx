import type { ReactNode } from "react";
import { Modal, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Product } from "@sales-app/shared";
import { Text } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { formatCurrency } from "../../lib/format";

export function ProductConfirmation({
  product,
  pending,
  disabled,
  refreshNotice,
  error,
  onConfirm,
  onCancel,
}: {
  product: Product;
  pending: boolean;
  disabled: boolean;
  refreshNotice: ReactNode;
  error?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent onRequestClose={() => !pending && onCancel()}>
      <ScrollView
        className="flex-1 bg-midnight/40"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          paddingHorizontal: 16,
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + 16,
        }}
      >
        <Card className="w-full max-w-md self-center gap-4">
          <Text variant="heading" role="heading" color="midnight">
            {product.archivedAt ? "Restore" : "Archive"} {product.name}?
          </Text>
          <Text>
            {product.archivedAt
              ? `New orders can include this product again at ${formatCurrency(product.sellingPrice)}.`
              : "This product will be removed from new orders. Submitted orders won’t change."}
          </Text>
          {error && <Text role="alert">{error}</Text>}
          {refreshNotice}
          <View className="flex-row flex-wrap justify-end gap-2">
            <Button
              variant="secondary"
              className="px-4"
              disabled={pending}
              onPress={onCancel}
            >
              Cancel
            </Button>
            <Button
              className="px-4"
              loading={pending}
              disabled={disabled}
              onPress={onConfirm}
            >
              {product.archivedAt ? "Confirm restore" : "Confirm archive"}
            </Button>
          </View>
        </Card>
      </ScrollView>
    </Modal>
  );
}
