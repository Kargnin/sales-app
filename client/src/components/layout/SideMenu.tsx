import React, { useEffect } from "react";
import {
  View,
  Image,
  TouchableOpacity,
  Pressable,
  ScrollView,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSegments, router } from "expo-router";
import type { User } from "@sales-app/shared";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  useReducedMotion,
} from "react-native-reanimated";
import { useUIStore } from "../../stores/uiStore";
import { useAuthStore } from "../../stores/authStore";
import type { MenuItem } from "./sideMenuItems";
import { Text } from "../ui/text";

const mascotPartner = require("../../../assets/mascot_partner.png");
const DRAWER_WIDTH = 320;

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function SideMenu({
  user,
  items,
  children,
}: {
  user: User;
  items: MenuItem[];
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const activeTab = useSegments().at(1);
  const isDrawerOpen = useUIStore((s) => s.isDrawerOpen);
  const closeDrawer = useUIStore((s) => s.closeDrawer);
  const logout = useAuthStore((s) => s.logout);

  const translateX = useSharedValue(-DRAWER_WIDTH);
  const backdropOpacity = useSharedValue(0);

  const isReducedMotion = useReducedMotion();

  useEffect(() => {
    if (isDrawerOpen) {
      if (isReducedMotion) {
        translateX.value = withTiming(0, { duration: 0 });
        backdropOpacity.value = withTiming(1, { duration: 0 });
      } else {
        translateX.value = withSpring(0, { damping: 20, stiffness: 90 });
        backdropOpacity.value = withTiming(1, { duration: 10 });
      }
    } else {
      if (isReducedMotion) {
        translateX.value = withTiming(-DRAWER_WIDTH, { duration: 0 });
        backdropOpacity.value = withTiming(0, { duration: 0 });
      } else {
        translateX.value = withTiming(-DRAWER_WIDTH, { duration: 10 });
        backdropOpacity.value = withTiming(0, { duration: 10 });
      }
    }
  }, [isDrawerOpen, isReducedMotion]);

  const drawerAnimatedStyle = useAnimatedStyle(() => {
    return {
      transform: [{ translateX: translateX.value }],
    };
  });

  const backdropAnimatedStyle = useAnimatedStyle(() => {
    return {
      opacity: backdropOpacity.value * 0.3,
    };
  });

  function renderItem(item: MenuItem) {
    const isActive = activeTab === item.name;

    return (
      <TouchableOpacity
        key={item.name}
        onPress={() => {
          closeDrawer();
          router.navigate(`/(admin)/${item.name}`);
        }}
        className={`flex-row items-center gap-3 rounded-xl p-3.5 mx-2 my-0.5 ${
          isActive
            ? "bg-surface-recessed border border-stone-border"
            : "active:bg-surface-recessed/50"
        }`}
        activeOpacity={0.7}
        accessibilityState={{ selected: isActive }}
        accessibilityRole="link"
        accessibilityLabel={`Navigate to ${item.label}`}
      >
        <Ionicons
          name={isActive ? item.activeIcon : item.icon}
          size={20}
          color={isActive ? "#343433" : "#474645"}
        />
        <Text variant="label-medium" color={isActive ? "charcoal" : "graphite"}>
          {item.label}
        </Text>
      </TouchableOpacity>
    );
  }

  return (
    <View className="flex-1 relative">
      {/* Main Content Area */}
      <View className="flex-1" aria-hidden={isDrawerOpen}>
        {children}
      </View>

      {/* Backdrop Dimming Overlay */}
      <AnimatedPressable
        pointerEvents={isDrawerOpen ? "auto" : "none"}
        accessible={false}
        style={backdropAnimatedStyle}
        className="absolute inset-0 bg-[#343433] z-40"
        onPress={closeDrawer}
      />

      {/* Drawer Container */}
      <Animated.View
        aria-hidden={!isDrawerOpen}
        pointerEvents={isDrawerOpen ? "auto" : "none"}
        style={[
          {
            top: 0,
            bottom: 0,
            width: DRAWER_WIDTH,
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 16,
            elevation: 16,
          },
          drawerAnimatedStyle,
        ]}
        className="absolute left-0 bg-canvas border-r border-stone-border shadow-2xl rounded-r-2xl z-50"
      >
        {/* User Profile Header Section */}
        <View className="px-6 mb-6 flex-row items-center gap-4">
          <View className="w-12 h-12 rounded-full overflow-hidden bg-mascot-peach border border-stone-border flex-shrink-0">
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
          <View className="flex-1 justify-center">
            <Text
              variant="heading-sm"
              color="charcoal"
              className="font-body-semibold text-[17px] leading-[22px] m-0"
              numberOfLines={1}
            >
              {user.username}
            </Text>
            <Text variant="caption" numberOfLines={1}>
              {user.tenantName}
            </Text>
          </View>
          <TouchableOpacity
            onPress={closeDrawer}
            className="w-12 h-12 items-center justify-center"
            accessibilityRole="button"
            accessibilityLabel="Close side menu"
          >
            <Ionicons name="close" size={22} color="#343433" />
          </TouchableOpacity>
        </View>

        {/* Primary Navigation Links */}
        <ScrollView
          className="flex-1 px-2"
          showsVerticalScrollIndicator={false}
        >
          {items.map(renderItem)}
        </ScrollView>

        {/* Bottom Utility Sections */}
        <View className="mt-auto px-2 pt-4 border-t border-stone-border">
          <TouchableOpacity
            onPress={logout}
            className="flex-row items-center gap-3 rounded-xl p-3.5 mx-2 my-0.5 mt-4 active:bg-surface-recessed/50"
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Sign out"
          >
            <Ionicons name="log-out-outline" size={20} color="#343433" />
            <Text variant="label-medium" color="charcoal">
              Sign out
            </Text>
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
  );
}
