import { Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { VisitListItem } from "@sales-app/shared";
import { formatTimestamp } from "../../lib/format";
import { Text } from "../../components/ui/text";
import { cn } from "../../lib/utils";
import { sessionLabels, verificationLabel } from "./visit-labels";

export function VisitRow({
  visit,
  onPress,
}: {
  visit: VisitListItem;
  onPress: () => void;
}) {
  const status = sessionLabels[visit.sessionStatus];
  const verification = verificationLabel(visit);
  const date = formatTimestamp(visit.startedAt);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`View visit at ${visit.shopName}, ${visit.salesmanName}, ${date}, ${status}, ${verification}`}
      className="flex-row items-center gap-2 rounded-10 border border-stone-border bg-surface p-4 active:bg-surface-recessed"
      onPress={onPress}
    >
      <View className="flex-1 min-w-0 gap-2 md:flex-row md:items-center md:gap-4">
        <View className="min-w-0 gap-1 md:flex-1">
          <Text variant="heading-sm" color="midnight">
            {visit.shopName}
          </Text>
          <Text variant="caption">
            {date} · {status}
          </Text>
        </View>
        <View className="flex-row flex-wrap items-center justify-between gap-2 md:flex-1">
          <Text variant="label-medium" className="shrink">
            {visit.salesmanName}
          </Text>
          <Text
            variant="caption"
            color="midnight"
            className={cn(
              "shrink rounded-pill px-3 py-1 font-body-medium",
              visit.canReview ? "bg-mascot-peach" : "bg-stone-border",
            )}
          >
            {verification}
          </Text>
        </View>
      </View>
      <Ionicons name="chevron-forward" size={18} />
    </Pressable>
  );
}
