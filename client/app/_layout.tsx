import "../global.css";

import { useEffect, useState } from "react";
import { Stack, type ErrorBoundaryProps } from "expo-router";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  useFonts,
} from "@expo-google-fonts/inter";
import { Fraunces_500Medium } from "@expo-google-fonts/fraunces";
import { View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import { observeReadLifecycle } from "../src/lib/readLifecycle";
import { reportError, startTelemetry } from "../src/lib/telemetry";
import { queryClient } from "../src/lib/queryClient";
import { observeWebSession, useAuthStore } from "../src/stores/authStore";
import { Button } from "../src/components/ui/button";
import { Text } from "../src/components/ui/text";
import { LoadError } from "../src/components/shared/LoadError";
import { CheckingSession } from "../src/components/layout/route-guard";
import { ClosureRecovery } from "../src/features/settings/closure-recovery";

startTelemetry();

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => reportError("RenderError", error), [error]);
  return (
    <View className="flex-1 bg-canvas justify-center items-center px-6">
      <View className="w-full max-w-sm gap-4">
        <Text accessibilityRole="alert">Couldn’t display this screen.</Text>
        <Button onPress={retry}>Try again</Button>
      </View>
    </View>
  );
}

export default function RootLayout() {
  const [attempt, setAttempt] = useState(0);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="dark" />
      <SessionNavigator
        key={attempt}
        retry={() => setAttempt((value) => value + 1)}
      />
    </GestureHandlerRootView>
  );
}

function SessionNavigator({ retry }: { retry: () => void }) {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400: Inter_400Regular,
    Inter_500: Inter_500Medium,
    Inter_600: Inter_600SemiBold,
    Fraunces_500: Fraunces_500Medium,
  });
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const closure = useAuthStore((state) => state.closure);
  const hydrate = useAuthStore((state) => state.hydrate);
  const logout = useAuthStore((state) => state.logout);
  const authError = useAuthStore((state) => state.authError);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);
  useEffect(observeWebSession, []);
  useEffect(observeReadLifecycle, []);
  useEffect(() => {
    if (fontError) reportError("RenderError", fontError);
  }, [fontError]);

  if (fontError)
    return (
      <View className="flex-1 bg-canvas justify-center items-center px-6">
        <LoadError message="Couldn’t load the app fonts." onRetry={retry} />
      </View>
    );
  if (!fontsLoaded || status === "loading") return <CheckingSession />;
  if (status === "tenantClosing") {
    return (
      closure && <ClosureRecovery key={closure.closureId} closure={closure} />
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
            {authError ?? "Check your connection and try again."}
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
    <QueryClientProvider
      key={user ? `${user.tenantId}:${user.id}` : status}
      client={queryClient}
    >
      <BottomSheetModalProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
          {/* Invitation links may arrive while a different account is active. */}
          <Stack.Screen name="(auth)" />
          {/* Each group checks its permission before mounting its navigator.
                A signed-in deep link can therefore explain a denied request. */}
          <Stack.Protected guard={status === "signedIn" && !!user}>
            <Stack.Screen name="(admin)" />
            <Stack.Screen name="shop-approvals" />
            <Stack.Screen name="visits" />
            <Stack.Screen
              name="notifications"
              options={{ title: "Notifications" }}
            />
            <Stack.Screen name="(salesman)" />
            <Stack.Screen
              name="field/shops/new"
              options={{ title: "Register shop" }}
            />
            <Stack.Screen
              name="field/shops/[shopId]"
              options={{ title: "Shop details" }}
            />
            <Stack.Screen
              name="field/visits/start"
              options={{ title: "Start visit" }}
            />
            <Stack.Screen
              name="field/visits/[visitId]"
              options={{ title: "Visit details" }}
            />
            <Stack.Screen
              name="field/orders/new"
              options={{ title: "New order" }}
            />
            <Stack.Screen
              name="field/orders/[id]"
              options={{ title: "Order receipt" }}
            />
          </Stack.Protected>
        </Stack>
      </BottomSheetModalProvider>
    </QueryClientProvider>
  );
}
