import { Redirect } from "expo-router";
import { useAuthStore } from "../src/stores/authStore";
import { AccessDenied, homeRoute } from "../src/components/layout/route-guard";

export default function Index() {
  const user = useAuthStore((s) => s.user);
  if (!user) return <Redirect href="/login" />;

  const href = homeRoute(user.role);
  return href ? <Redirect href={href} /> : <AccessDenied />;
}
