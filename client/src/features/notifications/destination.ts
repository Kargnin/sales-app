import {
  hasPermission,
  type Notification,
  type UserRole,
} from "@sales-app/shared";
import type { Href } from "expo-router";

export function destinationFor(
  role: UserRole,
  item: Notification,
): Href | null {
  if (hasPermission(role, "salesman:access")) {
    if (item.type === "order_status" && hasPermission(role, "orders:read"))
      return {
        pathname: "/field/orders/[id]",
        params: { id: item.relatedEntityId },
      };
    if (
      item.destination === "visit_detail" &&
      hasPermission(role, "visits:complete")
    )
      return {
        pathname: "/field/visits/[visitId]",
        params: { visitId: item.relatedEntityId },
      };
    // A Shop may have been corrected or approved since the notice arrived.
    if (
      item.destination === "shop_detail" &&
      hasPermission(role, "shops:read-submissions")
    )
      return {
        pathname: "/field/shops/[shopId]",
        params: { shopId: item.relatedEntityId, source: "submissions" },
      };
    return null;
  }
  if (!hasPermission(role, "admin:access")) return null;
  switch (item.destination) {
    case "shop_review":
      return {
        pathname: "/shop-approvals/[id]",
        params: { id: item.relatedEntityId },
      };
    case "shop_detail":
      return {
        pathname: "/(admin)/shops/[id]",
        params: { id: item.relatedEntityId },
      };
    case "order_detail":
      return {
        pathname: "/(admin)/orders/[id]",
        params: { id: item.relatedEntityId },
      };
    case "visit_review":
      return { pathname: "/visits/[id]", params: { id: item.relatedEntityId } };
    case "visit_detail":
      return null;
  }
}
