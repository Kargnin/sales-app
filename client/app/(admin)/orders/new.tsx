import { router, useLocalSearchParams } from "expo-router";
import { entityIdSchema } from "@sales-app/shared";
import { RouteGuard } from "../../../src/components/layout/route-guard";
import { OrderEntry } from "../../../src/features/orders/order-entry";

export default function NewOrder() {
  const { shopId } = useLocalSearchParams<{ shopId?: string }>();
  return (
    <RouteGuard permission="orders:submit">
      {(user) => (
        <OrderEntry
          key={user.id}
          user={user}
          initialShop={entityIdSchema.safeParse(shopId).data}
          onClose={() => router.replace("/(admin)/orders")}
          onAccepted={(id) =>
            router.replace({ pathname: "/(admin)/orders/[id]", params: { id } })
          }
        />
      )}
    </RouteGuard>
  );
}
