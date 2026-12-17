import type { Href } from "expo-router";
import type { Ionicons } from "@expo/vector-icons";
import {
  hasPermission,
  type Permission,
  type UserRole,
} from "@sales-app/shared";

export interface MenuItem {
  name: string;
  href: Href;
  label: string;
  tabLabel: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  permission: Permission;
}

export const adminTabs: MenuItem[] = [
  {
    name: "dashboard",
    href: "/(admin)/dashboard",
    label: "Dashboard",
    tabLabel: "Dashboard",
    icon: "grid-outline",
    activeIcon: "grid",
    permission: "dashboard:read-all",
  },
  {
    name: "shops",
    href: "/(admin)/shops",
    label: "Shops",
    tabLabel: "Shops",
    icon: "storefront-outline",
    activeIcon: "storefront",
    permission: "shops:read-all",
  },
  {
    name: "orders",
    href: "/(admin)/orders",
    label: "Orders",
    tabLabel: "Orders",
    icon: "cart-outline",
    activeIcon: "cart",
    permission: "orders:read-all",
  },
  {
    name: "products",
    href: "/(admin)/products",
    label: "Product Catalog",
    tabLabel: "Catalog",
    icon: "cube-outline",
    activeIcon: "cube",
    permission: "products:read",
  },
  {
    name: "team",
    href: "/(admin)/team",
    label: "Team Management",
    tabLabel: "Team",
    icon: "people-outline",
    activeIcon: "people",
    permission: "team:read",
  },
];

const visitHistory: MenuItem = {
  name: "visits",
  href: "/visits",
  label: "Visit history",
  tabLabel: "Visits",
  icon: "footsteps-outline",
  activeIcon: "footsteps",
  permission: "visits:read-all",
};

export const settingsItem: MenuItem = {
  name: "more",
  href: "/(admin)/more",
  label: "Profile & settings",
  tabLabel: "Settings",
  icon: "settings-outline",
  activeIcon: "settings",
  permission: "tenant:settings",
};

export function getMenuItems(role: UserRole) {
  if (!hasPermission(role, "admin:access")) return [];
  return [...adminTabs, visitHistory, settingsItem].filter(({ permission }) =>
    hasPermission(role, permission),
  );
}
