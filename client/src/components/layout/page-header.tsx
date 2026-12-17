import { ActivityIndicator, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "../ui/text";

export function PageHeader({
  title,
  refreshing,
  onRefresh,
  onBack,
}: {
  title: string;
  refreshing?: boolean;
  onRefresh?: () => void;
  onBack?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const back = onBack || (router.canGoBack() ? () => router.back() : null);
  return (
    <View
      className="border-b border-stone-border bg-canvas"
      style={{ paddingTop: insets.top }}
    >
      <View className="w-full max-w-4xl self-center flex-row items-center gap-3 px-4 py-3">
        <TouchableOpacity
          className="h-[48px] w-[48px] items-center justify-center rounded-full border border-stone-border bg-surface"
          accessibilityRole="button"
          accessibilityLabel={back ? "Back" : "Go to home"}
          onPress={back ?? (() => router.replace("/"))}
        >
          <Ionicons name={back ? "arrow-back" : "grid-outline"} size={22} />
        </TouchableOpacity>
        <Text
          variant="heading"
          role="heading"
          color="charcoal"
          className="flex-1 min-w-0 text-[21px] leading-[26px]"
        >
          {title}
        </Text>
        {onRefresh && (
          <TouchableOpacity
            className="h-[48px] w-[48px] items-center justify-center"
            accessibilityRole="button"
            accessibilityLabel="Refresh"
            accessibilityState={{ disabled: refreshing, busy: refreshing }}
            disabled={refreshing}
            onPress={onRefresh}
          >
            {refreshing ? (
              <ActivityIndicator />
            ) : (
              <Ionicons name="refresh-outline" size={22} />
            )}
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}
