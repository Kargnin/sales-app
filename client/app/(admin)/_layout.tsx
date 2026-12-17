import { router, Tabs, useSegments } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { View, Image, TouchableOpacity } from "react-native";
import type { User } from "@sales-app/shared";
import { Text } from "../../src/components/ui/text";
import { RouteGuard } from "../../src/components/layout/route-guard";
import { SideMenu } from "../../src/components/layout/SideMenu";
import {
  adminTabs,
  getMenuItems,
  settingsItem,
} from "../../src/components/layout/sideMenuItems";
import { useNotificationCount } from "../../src/hooks/queries/useNotifications";
import { useUIStore } from "../../src/stores/uiStore";

const EMBER_ORANGE = "#ff3e00";
const GRAPHITE = "#474645";
const MIDNIGHT = "#121212";
const CANVAS = "#fbfaf9";
const STONE_BORDER = "#f2f0ed";
const mascotPartner = require("../../assets/mascot_partner.png");

function greeting() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return "Good morning, Partner";
  if (hour >= 12 && hour < 18) return "Good afternoon, Partner";
  return "Good evening, Partner";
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
      <Ionicons name="notifications-outline" size={24} color={MIDNIGHT} />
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

function GlobalHeader() {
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
      ? greeting()
      : [...adminTabs, settingsItem].find((item) => item.name === activeTab)
          ?.label;

  return (
    <View
      className="flex-row items-center gap-3 px-4 border-b border-stone-border bg-canvas"
      style={{ paddingTop: insets.top + 12, paddingBottom: 12 }}
    >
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
      <Text
        variant="heading"
        color="charcoal"
        className="flex-1 text-[21px] leading-[26px]"
        role="heading"
      >
        {title}
      </Text>
      <NotificationBell key={activeTab} />
    </View>
  );
}

function AdminTabs({ user }: { user: User }) {
  const insets = useSafeAreaInsets();
  const items = getMenuItems(user.role);

  return (
    <SideMenu user={user} items={items}>
      <View className="flex-1 bg-canvas">
        <GlobalHeader />
        <Tabs
          backBehavior="history"
          screenOptions={{
            headerShown: false,
            tabBarActiveTintColor: MIDNIGHT,
            tabBarInactiveTintColor: GRAPHITE,
            tabBarStyle: {
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              backgroundColor: CANVAS,
              borderTopWidth: 1,
              borderTopColor: STONE_BORDER,
              height: insets.bottom + 66,
              paddingTop: 8,
              paddingBottom: insets.bottom + 4,
            },
            tabBarLabelStyle: {
              fontFamily: "Inter_500",
              fontSize: 12,
            },
          }}
        >
          {adminTabs.map((item) => (
            <Tabs.Protected key={item.name} guard={items.includes(item)}>
              <Tabs.Screen
                name={item.name}
                options={{
                  title: item.tabLabel,
                  // Give "Dashboard" enough room next to shorter tab names on narrow phones.
                  tabBarItemStyle: {
                    flex: item.name === "dashboard" ? 1.25 : 1,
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
                      color={focused ? EMBER_ORANGE : color}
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
