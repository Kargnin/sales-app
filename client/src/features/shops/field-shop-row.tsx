import { TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Shop, ShopSubmission } from "@sales-app/shared";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { ShopStatusBadge, shopStatusLabel } from "./ShopCard";
import { ShopContactActions } from "./ShopContactActions";

export function FieldShopRow({
  shop,
  showContacts,
  checking,
  onOpen,
}: {
  shop: Shop | ShopSubmission;
  showContacts: boolean;
  checking: boolean;
  onOpen: () => void;
}) {
  const reason = "rejectionReason" in shop && shop.rejectionReason;
  return (
    <Card className="gap-3 p-3">
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Shop ${shop.name}, ${shopStatusLabel(shop)}, ${shop.primaryPhone}`}
        accessibilityHint="View shop details"
        className="min-h-[48px] flex-row items-center gap-2"
        onPress={onOpen}
      >
        <View className="flex-1 min-w-0 gap-1">
          <Text variant="heading-sm" color="midnight" numberOfLines={2}>
            {shop.name}
          </Text>
          {shop.addressLine && (
            <Text numberOfLines={2}>{shop.addressLine}</Text>
          )}
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="tabular-nums">{shop.primaryPhone}</Text>
            <ShopStatusBadge shop={shop} />
          </View>
        </View>
        <Ionicons name="chevron-forward" size={20} />
      </TouchableOpacity>
      {reason && (
        <Text color="midnight" numberOfLines={3}>
          <Text variant="label-medium" color="ember">
            Correction needed.{" "}
          </Text>
          {reason}
        </Text>
      )}
      {showContacts && <ShopContactActions shop={shop} disabled={checking} />}
    </Card>
  );
}
