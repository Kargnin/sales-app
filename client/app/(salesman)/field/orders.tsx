import { OrdersList } from "../../../src/features/orders/orders-list";
import { useUIStore } from "../../../src/stores/uiStore";

export default function FieldOrders() {
  // Opening the personal total must leave any team refund filter behind.
  const version = useUIStore((state) => state.orderListVersion);
  return <OrdersList key={version} role="salesman" />;
}
