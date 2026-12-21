import { RouteGuard } from "../../../src/components/layout/route-guard";
import { OrderDetailScreen } from "../../../src/features/orders/order-detail";

export default function AdminOrderScreen() {
  return (
    <RouteGuard permission="admin:access">
      {(user) => <OrderDetailScreen user={user} />}
    </RouteGuard>
  );
}
