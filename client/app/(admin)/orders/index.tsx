import { OrdersList } from "../../../src/features/orders/orders-list";
import { useUIStore } from "../../../src/stores/uiStore";

export default function OrdersScreen() {
  // View all explicitly resets the list. Detail Back and ordinary tab changes
  // keep the current filters, search, scroll position and cursor.
  const version = useUIStore((state) => state.orderListVersion);
  return <OrdersList key={version} role="admin" />;
}
