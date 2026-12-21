import { Modal, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Shop } from "@sales-app/shared";
import type { ShopAction } from "../../hooks/queries/useShops";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";

export function ShopConfirmation({
  action,
  shop,
  pending,
  error,
  disabled,
  onCancel,
  onConfirm,
}: {
  action: ShopAction;
  shop: Shop;
  pending: boolean;
  error?: string;
  disabled: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const insets = useSafeAreaInsets();
  const confirming = action === "confirm-location";
  const location = shop.referenceLocation;
  const title = confirming
    ? "Confirm location for"
    : action === "archive"
      ? "Archive"
      : "Restore";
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
          <Text variant="heading" color="midnight" role="heading">
            {title} {shop.name}?
          </Text>
          {confirming && (
            <Text variant="label-medium">
              Revision {location.revisionNumber} · {location.latitude},{" "}
              {location.longitude}
            </Text>
          )}
          <Text>
            {confirming
              ? location.source === "device_current"
                ? "Approval stays unchanged. Only a qualifying device reading can become trusted for automatic visit checks."
                : "This location stays untrusted after confirmation. Visits will need manual review. The shop’s approval status stays unchanged."
              : action === "archive"
                ? "This shop won’t accept new visits or orders. Its approval status and history will be preserved."
                : shop.approvalStatus === "approved"
                  ? "This approved shop will be available for new visits and orders again."
                  : "This shop will return to the list. It still needs approval before new visits or orders."}
          </Text>
          {error && <Text role="alert">{error}</Text>}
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
              {confirming
                ? "Confirm revision"
                : action === "archive"
                  ? "Confirm archive"
                  : "Confirm restore"}
            </Button>
          </View>
        </Card>
      </ScrollView>
    </Modal>
  );
}
