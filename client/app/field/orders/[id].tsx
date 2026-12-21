import { RouteGuard } from "../../../src/components/layout/route-guard";
import { OrderDetailScreen } from "../../../src/features/orders/order-detail";

export default function FieldOrderScreen() {
  return (
    <RouteGuard permission="salesman:access">
      {(user) => <OrderDetailScreen user={user} />}
    </RouteGuard>
  );
}
