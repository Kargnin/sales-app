import { router, Tabs, useSegments } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  View,
  Image,
  TouchableOpacity,
  useWindowDimensions,
} from "react-native";
import type { User } from "@sales-app/shared";
import { Text } from "../../src/components/ui/text";
import { RouteGuard } from "../../src/components/layout/route-guard";
import { useAdminLayout } from "../../src/components/layout/use-admin-layout";
import { useThemeColor } from "../../src/components/ui/use-theme-color";
import { SideMenu } from "../../src/components/layout/SideMenu";
import {
  adminTabs,
  getMenuItems,
  settingsItem,
} from "../../src/components/layout/sideMenuItems";
import { useNotificationCount } from "../../src/hooks/queries/useNotifications";
import { useUIStore } from "../../src/stores/uiStore";

// Share the width by label length, including the tab button's inner padding.
const tabWidths: Record<string, number> = {
  dashboard: 96,
  shops: 62,
  orders: 68,
  products: 76,
  team: 58,
};

const mascotPartner = require("../../assets/mascot_partner.png");

function greeting(name: string) {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return `Good morning, ${name}`;
  if (hour >= 12 && hour < 18) return `Good afternoon, ${name}`;
  return `Good evening, ${name}`;
}

function NotificationBell() {
  const { data, error } = useNotificationCount();
  const count = data?.unreadCount;
  const label = error
    ? "Notifications, unread count unavailable"
    : count === undefined
      ? "Notifications"
      : `Notifications, ${count} unread`;
  return (
    <TouchableOpacity
      onPress={() => router.push("/notifications")}
      className="h-[48px] w-[48px] items-center justify-center rounded-full border border-stone-border bg-surface"
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons
        name="notifications-outline"
        size={24}
        color={useThemeColor("midnight")}
      />
      {!error && count !== undefined && count > 0 && (
        <View className="absolute -top-1 -right-1 min-w-5 min-h-5 items-center rounded-pill bg-ember-orange px-1">
          <Text
            variant="caption"
            color="midnight"
            className="font-body-semibold"
            selectable={false}
          >
            {count > 99 ? "99+" : count}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

function GlobalHeader({ user, pinned }: { user: User; pinned: boolean }) {
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const activeTab = segments.at(1);
  const openDrawer = useUIStore((s) => s.openDrawer);
  if (
    (activeTab === "shops" ||
      activeTab === "products" ||
      activeTab === "orders" ||
      activeTab === "team") &&
    segments.at(2)
  )
    return null;
  const title =
    activeTab === "dashboard"
      ? greeting(user.username)
      : [...adminTabs, settingsItem].find((item) => item.name === activeTab)
          ?.label;

  return (
    <View
      className="border-b border-stone-border bg-canvas"
      style={{ paddingTop: insets.top + 12, paddingBottom: 12 }}
    >
      <View className="w-full self-center max-w-5xl flex-row items-center gap-3 px-4">
        {!pinned && (
          <TouchableOpacity
            onPress={openDrawer}
            className="w-[48px] h-[48px] rounded-full bg-mascot-peach overflow-hidden border border-stone-border"
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Open side menu"
          >
            <Image
              source={mascotPartner}
              style={{
                width: "100%",
                height: "100%",
                transform: [{ scale: 1.15 }],
              }}
              resizeMode="cover"
            />
          </TouchableOpacity>
        )}
        <Text
          variant="heading"
          color="charcoal"
          className="flex-1 min-w-0 text-[19px] leading-[25px] sm:text-[21px] sm:leading-[26px]"
          accessibilityLabel={title}
          numberOfLines={3}
          role="heading"
        >
          {title}
        </Text>
        <NotificationBell key={activeTab} />
      </View>
    </View>
  );
}

function AdminTabs({ user }: { user: User }) {
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const items = getMenuItems(user.role);
  const { menuWidth } = useAdminLayout();
  const { width } = useWindowDimensions();
  const pinned = menuWidth > 0;
  const active = useThemeColor("ember-ink");
  const inactive = useThemeColor("graphite");
  const canvas = useThemeColor("canvas");
  const border = useThemeColor("stone-border");

  return (
    <SideMenu user={user} items={items} menuWidth={menuWidth}>
      <View
        className="flex-1 bg-canvas"
        style={{ paddingBottom: pinned ? insets.bottom : 0 }}
      >
        <GlobalHeader user={user} pinned={pinned} />
        <Tabs
          backBehavior="history"
          tabBar={pinned ? () => null : undefined}
          screenOptions={{
            headerShown: false,
            tabBarActiveTintColor: active,
            tabBarInactiveTintColor: inactive,
            tabBarLabelPosition: "below-icon",
            tabBarStyle: {
              backgroundColor: canvas,
              borderTopWidth: 1,
              borderTopColor: border,
              height: insets.bottom + 66,
              paddingTop: 4,
              paddingBottom: insets.bottom,
            },
            tabBarLabel: ({ focused, children }) => (
              <Text
                variant="caption"
                color={focused ? "ember" : "graphite"}
                className="font-body-medium"
                selectable={false}
                numberOfLines={1}
                maxFontSizeMultiplier={Math.max(1, Math.min(width / 270, 1.5))}
              >
                {children}
              </Text>
            ),
          }}
        >
          {adminTabs.map((item, index) => (
            <Tabs.Protected key={item.name} guard={items.includes(item)}>
              <Tabs.Screen
                name={item.name}
                listeners={{
                  tabPress(event) {
                    // A Visit or notification can open detail as the sole
                    // screen. Reselecting the tab should still open its list.
                    if (
                      segments.at(1) === item.name &&
                      segments.at(2) === "[id]"
                    ) {
                      event.preventDefault();
                      router.dismissTo(item.href);
                    }
                  },
                }}
                options={{
                  title: item.tabLabel,
                  tabBarAccessibilityLabel: `${item.tabLabel}, tab, ${index + 1} of ${adminTabs.length}`,
                  tabBarItemStyle: {
                    flex: width < 500 ? tabWidths[item.name] : 1,
                  },
                  tabBarHideOnKeyboard:
                    item.name === "shops" ||
                    item.name === "products" ||
                    item.name === "orders" ||
                    item.name === "team",
                  tabBarIcon: ({ color, focused }) => (
                    <Ionicons
                      name={focused ? item.activeIcon : item.icon}
                      size={22}
                      color={color}
                    />
                  ),
                }}
              />
            </Tabs.Protected>
          ))}
          <Tabs.Protected guard={items.includes(settingsItem)}>
            <Tabs.Screen
              name={settingsItem.name}
              options={{
                href: null,
                title: settingsItem.label,
                tabBarHideOnKeyboard: true,
              }}
            />
          </Tabs.Protected>
        </Tabs>
      </View>
    </SideMenu>
  );
}

export default function AdminLayout() {
  return (
    <RouteGuard permission="admin:access">
      {(user) => <AdminTabs user={user} />}
    </RouteGuard>
  );
}
