import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { entityIdSchema, hasPermission, type User } from "@sales-app/shared";
import { PageHeader } from "../../../src/components/layout/page-header";
import {
  AccessDenied,
  RouteGuard,
} from "../../../src/components/layout/route-guard";
import { Text } from "../../../src/components/ui/text";
import { OrderEntry } from "../../../src/features/orders/order-entry";
import { useFieldVisitDetail } from "../../../src/hooks/queries/useFieldVisits";

function openReceipt(id: string) {
  router.replace({ pathname: "/field/orders/[id]", params: { id } });
}

function VisitOrder({ user, visitId }: { user: User; visitId: string }) {
  const session = useFieldVisitDetail(user, visitId);
  return (
    <OrderEntry
      user={user}
      session={session}
      onAccepted={openReceipt}
      onClose={() =>
        router.replace({
          pathname: "/field/visits/[visitId]",
          params: { visitId },
        })
      }
    />
  );
}

export default function NewFieldOrder() {
  const { shopId, visitId } = useLocalSearchParams<{
    shopId?: string;
    visitId?: string;
  }>();
  return (
    <RouteGuard permission="salesman:access">
      {(user) => {
        if (
          !hasPermission(user.role, "orders:submit") ||
          (visitId !== undefined &&
            !hasPermission(user.role, "visits:complete"))
        )
          return <AccessDenied />;
        // The server supplies the Shop for a linked order. Ambiguous links
        // must never turn into a direct phone order.
        if (
          (shopId !== undefined && visitId !== undefined) ||
          (visitId !== undefined &&
            !entityIdSchema.safeParse(visitId).success) ||
          (shopId !== undefined && !entityIdSchema.safeParse(shopId).success)
        )
          return (
            <View className="flex-1 bg-canvas">
              <PageHeader title="New order" />
              <Text role="alert" className="p-4">
                This order link is invalid.
              </Text>
            </View>
          );
        return visitId ? (
          <VisitOrder key={visitId} user={user} visitId={visitId} />
        ) : (
          <OrderEntry
            key={shopId}
            user={user}
            initialShop={shopId}
            onAccepted={openReceipt}
            onClose={() => router.replace("/(salesman)/field")}
          />
        );
      }}
    </RouteGuard>
  );
}
