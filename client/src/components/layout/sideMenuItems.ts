import type { Ionicons } from "@expo/vector-icons";
import {
  hasPermission,
  type Permission,
  type UserRole,
} from "@sales-app/shared";

export interface MenuItem {
  name: string;
  label: string;
  tabLabel: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  permission: Permission;
}

export const adminTabs: MenuItem[] = [
  {
    name: "dashboard",
    label: "Dashboard",
    tabLabel: "Dashboard",
    icon: "grid-outline",
    activeIcon: "grid",
    permission: "dashboard:read-all",
  },
  {
    name: "shops",
    label: "Shops",
    tabLabel: "Shops",
    icon: "storefront-outline",
    activeIcon: "storefront",
    permission: "shops:read-all",
  },
  {
    name: "orders",
    label: "Orders",
    tabLabel: "Orders",
    icon: "cart-outline",
    activeIcon: "cart",
    permission: "orders:read-all",
  },
  {
    name: "products",
    label: "Product Catalog",
    tabLabel: "Catalog",
    icon: "cube-outline",
    activeIcon: "cube",
    permission: "products:read",
  },
  {
    name: "team",
    label: "Team Management",
    tabLabel: "Team",
    icon: "people-outline",
    activeIcon: "people",
    permission: "team:read",
  },
];

export function getMenuItems(role: UserRole) {
  if (!hasPermission(role, "admin:access")) return [];
  return adminTabs.filter(({ permission }) => hasPermission(role, permission));
}
