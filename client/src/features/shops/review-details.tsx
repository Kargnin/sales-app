import { View } from "react-native";
import type { Shop, ShopReview, ShopHistoryEntry } from "@sales-app/shared";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { cn } from "../../lib/utils";
import { approvalLabels } from "./ShopCard";

export function ApprovalStatus({
  shop,
  compact,
}: {
  shop: Shop;
  compact?: boolean;
}) {
  return (
    <View
      className={cn(
        "rounded-pill px-3 py-1",
        !compact && "self-start",
        shop.approvalStatus === "pending_approval"
          ? "bg-warning/20"
          : shop.approvalStatus === "approved"
            ? "bg-success/15"
            : "bg-mascot-peach",
      )}
    >
      <Text variant="caption" color="midnight" className="font-body-medium">
        {compact ? "Pending" : approvalLabels[shop.approvalStatus]}
        {shop.archivedAt && " · Archived"}
      </Text>
    </View>
  );
}

export function Registration({ review }: { review: ShopReview }) {
  const { shop, registeredByName, lastRejectionReason } = review;
  return (
    <Card className="gap-3">
      <ApprovalStatus shop={shop} />
      <Text variant="display" color="midnight" role="heading">
        {shop.name}
      </Text>
      <View className="gap-1">
        <Text variant="label-medium" color="charcoal">
          {shop.primaryPhone}
        </Text>
        <Text>{shop.addressLine ?? "No address provided"}</Text>
      </View>
      <View className="border-t border-stone-border pt-3 gap-1">
        <Text variant="label-medium">Registered by {registeredByName}</Text>
        <Text variant="caption">
          {new Date(shop.createdAt).toLocaleString()}
        </Text>
      </View>
      {lastRejectionReason && shop.approvalStatus !== "approved" && (
        <View className="rounded-10 p-3 gap-1 bg-surface-recessed">
          <Text variant="label-medium" color="charcoal">
            {shop.approvalStatus === "rejected"
              ? "Rejection reason"
              : "Previous rejection reason"}
          </Text>
          <Text>{lastRejectionReason}</Text>
        </View>
      )}
    </Card>
  );
}

const eventLabels = {
  pending_approval: "Submitted for approval",
  approved: "Approved",
  resubmitted: "Resubmitted for approval",
  edited: "Details updated",
  archived: "Archived",
  restored: "Restored",
  rejected: "Rejected",
};

export function History({ entries }: { entries: ShopHistoryEntry[] }) {
  return (
    <View className="gap-3">
      <Text role="heading" variant="heading-sm" color="charcoal">
        Shop history
      </Text>
      {entries.map((entry) => (
        <View
          key={entry.id}
          className="flex-row items-start gap-3 border-t border-stone-border pt-3"
        >
          <View className="bg-stone-border rounded-pill px-2 py-1">
            <Text
              variant="caption"
              color="midnight"
              className="font-body-medium"
            >
              v{entry.version}
            </Text>
          </View>
          <View className="flex-1 gap-1">
            <Text variant="label-medium" color="charcoal">
              {eventLabels[entry.eventType]} · {entry.actorName}
            </Text>
            <Text variant="caption">
              {new Date(entry.createdAt).toLocaleString()}
            </Text>
            {entry.eventType === "rejected" && (
              <>
                <Text>{entry.reason}</Text>
                {entry.cancelledOrderCount > 0 && (
                  <Text variant="caption">
                    {entry.cancelledOrderCount}{" "}
                    {entry.cancelledOrderCount === 1 ? "order" : "orders"}{" "}
                    cancelled
                  </Text>
                )}
              </>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}
