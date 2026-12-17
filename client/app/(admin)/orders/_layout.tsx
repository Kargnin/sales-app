import { Stack } from "expo-router/stack";

export const unstable_settings = { anchor: "index" };

export default function OrdersLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
