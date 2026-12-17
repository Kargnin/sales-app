import { useEffect, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { CheckingSession } from "../../../src/components/layout/route-guard";
import { LoadError } from "../../../src/components/shared/LoadError";
import { AuthScreen } from "../../../src/features/auth/auth-screen";
import {
  finishRedirect,
  storageError,
} from "../../../src/features/auth/invitation";
import { trackOutcome } from "../../../src/lib/telemetry";
import { useAuthStore } from "../../../src/stores/authStore";

export default function AuthCallback() {
  const { error } = useLocalSearchParams();
  const signedOut = useAuthStore((state) => state.status === "signedOut");
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (blocked) return;
    if (!finishRedirect()) {
      setBlocked(true);
      return;
    }
    trackOutcome("sign_in", error || signedOut ? "rejected" : "success");
    router.replace(error || signedOut ? "/login?error=provider" : "/login");
  }, [error, signedOut, blocked]);
  if (blocked)
    return (
      <AuthScreen
        title="Can’t finish sign-in"
        subtitle="We couldn’t read this tab’s sign-in details."
      >
        <LoadError message={storageError} onRetry={() => setBlocked(false)} />
      </AuthScreen>
    );
  return <CheckingSession />;
}
