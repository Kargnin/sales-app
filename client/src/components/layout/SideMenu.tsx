import { useEffect, useState, type ReactNode } from "react";
import {
  View,
  Image,
  Modal,
  TouchableOpacity,
  Pressable,
  ScrollView,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Link, useSegments } from "expo-router";
import type { User } from "@sales-app/shared";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUIStore } from "../../stores/uiStore";
import { settingsItem, type MenuItem } from "./sideMenuItems";
import { ModalStatusBar } from "./modal-status-bar";
import { SignOutDialog } from "../../features/settings/sign-out-dialog";
import { Text } from "../ui/text";
import { useThemeColor } from "../ui/use-theme-color";

const mascotPartner = require("../../../assets/mascot_partner.png");

export function SideMenu({
  user,
  items,
  menuWidth,
  children,
}: {
  user: User;
  items: MenuItem[];
  menuWidth: number;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const activeTab = useSegments().at(1);
  const isDrawerOpen = useUIStore((s) => s.isDrawerOpen);
  const closeDrawer = useUIStore((s) => s.closeDrawer);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const hasSettings = items.includes(settingsItem);
  const pinned = menuWidth > 0;
  const drawer = !pinned && isDrawerOpen;
  const active = useThemeColor("ember-ink");
  const inactive = useThemeColor("graphite");

  useEffect(() => {
    if (pinned) closeDrawer();
  }, [pinned, closeDrawer]);

  function renderItem(item: MenuItem) {
    const selected = activeTab === item.name;
    return (
      <Link key={item.name} href={item.href} asChild onPress={closeDrawer}>
        <TouchableOpacity
          className={`flex-row min-h-[48px] items-center gap-3 rounded-10 px-3 py-3 mx-3 my-0.5 ${
            selected ? "bg-stone-border" : "active:bg-surface-recessed"
          }`}
          activeOpacity={0.7}
          accessibilityState={{ selected }}
          accessibilityRole="link"
          accessibilityLabel={`Navigate to ${item.label}`}
        >
          <Ionicons
            name={selected ? item.activeIcon : item.icon}
            size={20}
            color={selected ? active : inactive}
          />
          <Text
            variant="label-medium"
            className="shrink"
            color={selected ? "ember" : "graphite"}
            selectable={false}
          >
            {item.label}
          </Text>
        </TouchableOpacity>
      </Link>
    );
  }

  const menu = (pinned || drawer) && (
    <View
      className="bg-canvas border-r border-stone-border"
      style={{ width: pinned ? menuWidth : 320, maxWidth: "100%" }}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 12,
        }}
        accessibilityLabel="Admin navigation"
      >
        <View className="px-4 mb-5 flex-row items-center gap-2">
          {hasSettings && (
            <Link href={settingsItem.href} asChild onPress={closeDrawer}>
              <TouchableOpacity
                className="flex-1 min-h-[48px] flex-row items-center gap-3"
                activeOpacity={0.7}
                accessibilityRole="link"
                accessibilityLabel={`Open profile for ${user.username}`}
              >
                <View className="w-12 h-12 rounded-full overflow-hidden bg-mascot-peach border border-stone-border">
                  <Image
                    source={mascotPartner}
                    style={{
                      width: "100%",
                      height: "100%",
                      transform: [{ scale: 1.15 }],
                    }}
                    resizeMode="cover"
                  />
                </View>
                <View className="flex-1 min-w-0 justify-center">
                  <Text
                    variant="heading-sm"
                    color="charcoal"
                    className="text-[17px] leading-[22px]"
                    numberOfLines={1}
                    selectable={false}
                    ellipsizeMode="tail"
                  >
                    {user.username}
                  </Text>
                  <Text
                    variant="caption"
                    numberOfLines={1}
                    selectable={false}
                    ellipsizeMode="tail"
                  >
                    {user.tenantName}
                  </Text>
                </View>
              </TouchableOpacity>
            </Link>
          )}
          {!pinned && (
            <TouchableOpacity
              onPress={closeDrawer}
              className="w-12 h-12 items-center justify-center"
              accessibilityRole="button"
              accessibilityLabel="Close side menu"
            >
              <Ionicons name="close" size={22} color={inactive} />
            </TouchableOpacity>
          )}
        </View>
        <View className="grow pb-3">
          {items.filter((item) => item !== settingsItem).map(renderItem)}
        </View>
        <View className="pt-3 border-t border-stone-border">
          {hasSettings && renderItem(settingsItem)}
          <TouchableOpacity
            onPress={() => setConfirmSignOut(true)}
            className="flex-row min-h-[48px] items-center gap-3 rounded-10 p-3 mx-3 my-0.5 active:bg-surface-recessed"
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Sign out"
          >
            <Ionicons name="log-out-outline" size={20} color={inactive} />
            <Text variant="label-medium" color="charcoal">
              Sign out
            </Text>
          </TouchableOpacity>
        </View>
        {confirmSignOut && (
          <SignOutDialog onClose={() => setConfirmSignOut(false)} />
        )}
      </ScrollView>
    </View>
  );

  return (
    <View className="flex-1 flex-row bg-canvas">
      {pinned && menu}
      <View className="flex-1 min-w-0" aria-hidden={drawer}>
        {children}
      </View>
      {drawer && (
        <Modal
          transparent
          statusBarTranslucent
          navigationBarTranslucent
          onRequestClose={closeDrawer}
        >
          <View
            className="flex-1 flex-row bg-midnight/40"
            accessibilityViewIsModal
          >
            {menu}
            <Pressable
              accessible={false}
              focusable={false}
              tabIndex={-1}
              className="flex-1"
              onPress={closeDrawer}
            />
            <ModalStatusBar height={insets.top} />
          </View>
        </Modal>
      )}
    </View>
  );
}
