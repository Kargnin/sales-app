import { useEffect } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { CheckingSession } from "../../../src/components/layout/route-guard";
import { finishRedirect } from "../../../src/features/auth/invitation";
import { useAuthStore } from "../../../src/stores/authStore";

export default function AuthCallback() {
  const { error } = useLocalSearchParams();
  const signedOut = useAuthStore((state) => state.status === "signedOut");
  useEffect(() => {
    finishRedirect();
    router.replace(error || signedOut ? "/login?error=provider" : "/login");
  }, [error, signedOut]);
  return <CheckingSession />;
}
