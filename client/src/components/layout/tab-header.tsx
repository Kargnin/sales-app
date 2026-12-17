import type { ReactNode } from "react";
import { Image, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "../ui/text";

const mascotPartner = require("../../../assets/mascot_partner.png");

export function greeting(name: string) {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return `Good morning, ${name}`;
  if (hour >= 12 && hour < 18) return `Good afternoon, ${name}`;
  return `Good evening, ${name}`;
}

export function TabHeader({
  title,
  subtitle,
  avatar,
  children,
}: {
  title: string;
  subtitle?: string;
  avatar?: { label: string; onPress: () => void };
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      className="border-b border-stone-border bg-canvas"
      style={{ paddingTop: insets.top + 12, paddingBottom: 12 }}
    >
      <View className="w-full self-center max-w-5xl flex-row items-center gap-3 px-4">
        {avatar && (
          <TouchableOpacity
            onPress={avatar.onPress}
            className="w-[48px] h-[48px] rounded-full bg-mascot-peach overflow-hidden border border-stone-border"
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={avatar.label}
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
        <View className="flex-1 min-w-0">
          <Text
            variant="heading"
            color="charcoal"
            className="text-[19px] leading-[25px] sm:text-[21px] sm:leading-[26px]"
            accessibilityLabel={title}
            numberOfLines={3}
            role="heading"
          >
            {title}
          </Text>
          {subtitle && <Text numberOfLines={1}>{subtitle}</Text>}
        </View>
        {children}
      </View>
    </View>
  );
}
