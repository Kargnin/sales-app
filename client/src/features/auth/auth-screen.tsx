import type { ReactNode } from "react";
import { Image, KeyboardAvoidingView, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Text } from "../../components/ui/text";

const welcome = require("../../../assets/mascot_welcome.png");

export function AuthScreen({
  title,
  subtitle,
  mascot,
  children,
}: {
  title: string;
  subtitle: string;
  mascot?: boolean;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      className="flex-1 bg-canvas"
      behavior={process.env.EXPO_OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          paddingTop: insets.top + 32,
          paddingBottom: insets.bottom + 32,
          paddingHorizontal: 20,
        }}
      >
        <View className="w-full max-w-sm self-center gap-7">
          {mascot ? (
            <View
              className="self-center w-48 h-48 overflow-hidden rounded-full border-4 border-surface bg-mascot-sand"
              aria-hidden
            >
              <Image
                source={welcome}
                style={{ width: "100%", height: "100%" }}
              />
            </View>
          ) : (
            <View
              className="self-center h-14 w-14 items-center justify-center rounded-10 border border-stone-border bg-surface"
              aria-hidden
            >
              <Ionicons name="people" size={28} />
            </View>
          )}
          <View className="gap-2">
            <Text
              role="heading"
              variant="display"
              color="charcoal"
              className="text-center"
            >
              {title}
            </Text>
            <Text className="text-center">{subtitle}</Text>
          </View>
          {children}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
