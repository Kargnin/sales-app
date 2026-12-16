import "../global.css";

import { useEffect } from "react";
import { Stack } from "expo-router";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  useFonts,
} from "@expo-google-fonts/inter";
import { Fraunces_500Medium } from "@expo-google-fonts/fraunces";
import { ActivityIndicator, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import { queryClient } from "../src/lib/queryClient";
import { useAuthStore } from "../src/stores/authStore";
import { Button } from "../src/components/ui/button";
import { Text } from "../src/components/ui/text";

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Inter_400: Inter_400Regular,
    Inter_500: Inter_500Medium,
    Inter_600: Inter_600SemiBold,
    Fraunces_500: Fraunces_500Medium,
  });
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const hydrate = useAuthStore((state) => state.hydrate);
  const logout = useAuthStore((state) => state.logout);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  if (!fontsLoaded || status === "loading") {
    return (
      <View className="flex-1 justify-center items-center bg-canvas">
        <ActivityIndicator
          accessibilityLabel="Checking your session"
          size="large"
        />
      </View>
    );
  }

  if (status === "offline") {
    return (
      <View className="flex-1 bg-canvas justify-center items-center px-6">
        <View className="w-full max-w-sm gap-4">
          <Text variant="heading" color="charcoal" accessibilityRole="header">
            Can’t verify your session
          </Text>
          <Text accessibilityRole="alert">
            Check your connection and try again. Your sign-in details are still
            saved on this device.
          </Text>
          <Button onPress={hydrate} accessibilityRole="button">
            Try again
          </Button>
          <Button
            onPress={logout}
            variant="secondary"
            accessibilityRole="button"
          >
            Sign out
          </Button>
        </View>
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider
        key={user ? `${user.tenantId}:${user.id}` : "signedOut"}
        client={queryClient}
      >
        <BottomSheetModalProvider>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="index" />
            <Stack.Protected guard={status === "signedOut"}>
              <Stack.Screen name="(auth)" />
            </Stack.Protected>
            <Stack.Protected guard={user?.role === "admin"}>
              <Stack.Screen name="(admin)" />
            </Stack.Protected>
            <Stack.Protected guard={user?.role === "salesman"}>
              <Stack.Screen name="(salesman)" />
            </Stack.Protected>
          </Stack>
        </BottomSheetModalProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
