import type { ReactNode } from "react";
import { ActivityIndicator, View } from "react-native";
import { router } from "expo-router";
import {
  hasPermission,
  type Permission,
  type User,
  type UserRole,
} from "@sales-app/shared";
import { useAuthStore } from "../../stores/authStore";
import { Button } from "../ui/button";
import { Text } from "../ui/text";

export function homeRoute(role: UserRole) {
  if (hasPermission(role, "admin:access")) return "/(admin)/dashboard";
  if (hasPermission(role, "salesman:access")) return "/(salesman)";
  return null;
}

export function CheckingSession() {
  return (
    <View className="flex-1 justify-center items-center gap-4 bg-canvas">
      <ActivityIndicator size="large" />
      <Text role="status">Checking your session</Text>
    </View>
  );
}

export function AccessDenied() {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const salesman = user?.role === "salesman";
  const home = user && !salesman && homeRoute(user.role);
  return (
    <View className="flex-1 bg-canvas justify-center items-center px-6">
      <View className="w-full max-w-sm gap-4">
        <Text variant="heading" color="charcoal" role="heading">
          Access denied
        </Text>
        <Text role="alert">
          {salesman
            ? "You’re signed in as a Salesman. This version is for Admins only."
            : "Your account can’t open this page."}
        </Text>
        {home && (
          <Button onPress={() => router.replace(home)}>Go to home</Button>
        )}
        <Button onPress={logout} variant="secondary">
          Sign out
        </Button>
      </View>
    </View>
  );
}

export function RouteGuard({
  permission,
  children,
}: {
  permission: Permission;
  children: (user: User) => ReactNode;
}) {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  if (status === "loading") return <CheckingSession />;
  // Root owns offline recovery and removes the group when signed out.
  if (status !== "signedIn" || !user) return null;
  if (!hasPermission(user.role, permission)) return <AccessDenied />;
  return children(user);
}
