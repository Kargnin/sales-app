import { Tabs, useSegments } from "expo-router";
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
} from "../../src/components/layout/sideMenuItems";
import { useAuthStore } from "../../src/stores/authStore";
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

function GlobalHeader() {
  const insets = useSafeAreaInsets();
  const activeTab = useSegments().at(1);
  const openDrawer = useUIStore((s) => s.openDrawer);
  const logout = useAuthStore((s) => s.logout);
  const title =
    activeTab === "dashboard"
      ? greeting()
      : adminTabs.find((item) => item.name === activeTab)?.label;

  return (
    <View
      className="flex-row items-center gap-3 px-4 border-b border-stone-border bg-canvas"
      style={{ paddingTop: insets.top + 12, paddingBottom: 12 }}
    >
      <TouchableOpacity
        onPress={openDrawer}
        className="w-12 h-12 rounded-full bg-mascot-peach overflow-hidden border border-stone-border"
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
      <TouchableOpacity
        onPress={logout}
        className="min-h-12 justify-center px-2"
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Sign out"
      >
        <Text variant="label-medium" color="midnight">
          Sign out
        </Text>
      </TouchableOpacity>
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
          <Tabs.Screen name="more" options={{ href: null }} />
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
