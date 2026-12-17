import type { ComponentProps } from "react";
import type { Tabs } from "expo-router";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "../ui/text";
import { useThemeColor } from "../ui/use-theme-color";

export function useTabBarOptions(): ComponentProps<
  typeof Tabs
>["screenOptions"] {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const active = useThemeColor("ember-ink");
  const inactive = useThemeColor("graphite");
  const canvas = useThemeColor("canvas");
  const border = useThemeColor("stone-border");

  return {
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
  };
}
