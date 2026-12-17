import { useEffect, useState } from "react";
import { ActivityIndicator } from "react-native";
import { verifiedInviteSchema } from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { ApiError, apiClient } from "../../lib/apiClient";
import { useAuthStore } from "../../stores/authStore";
import { AuthScreen } from "./auth-screen";
import { discardInvitation } from "./invitation";
import { SignupForm } from "./signup-form";

export function VerifyInvitation({ token }: { token: string }) {
  const logout = useAuthStore((state) => state.logout);
  const [attempt, setAttempt] = useState(0);
  const [tenantName, setTenantName] = useState<string>();
  const [error, setError] = useState<Error>();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    apiClient("/auth/verify-invite", verifiedInviteSchema, {
      method: "POST",
      body: { token },
      signal,
    }).then(
      (invitation) => {
        if (!signal.aborted) setTenantName(invitation.tenantName);
      },
      (reason) => {
        if (!signal.aborted) setError(reason);
      },
    );
    return () => controller.abort();
  }, [token, attempt]);

  if (tenantName) return <SignupForm invitation={{ token, tenantName }} />;
  if (!error) {
    return (
      <AuthScreen
        title="Checking invitation"
        subtitle="We’re checking that this invitation matches your account."
      >
        <ActivityIndicator accessibilityLabel="Checking invitation" />
      </AuthScreen>
    );
  }
  const expired = error instanceof ApiError && error.status === 410;
  const wrongAccount = error instanceof ApiError && error.status === 403;
  return (
    <AuthScreen
      title="Can’t join this team"
      subtitle={
        expired
          ? "Ask your Admin for a new invitation link."
          : wrongAccount
            ? "Only the account your Admin invited can join."
            : "We couldn’t verify your invitation. Try again."
      }
    >
      <Text role="alert">{error.message}</Text>
      {!expired && !wrongAccount && (
        <Button
          onPress={() => {
            setError(undefined);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </Button>
      )}
      {!expired && (
        <Button
          variant={wrongAccount ? "primary" : "secondary"}
          onPress={logout}
        >
          Use a different account
        </Button>
      )}
      <Button variant="secondary" onPress={discardInvitation}>
        Leave invitation
      </Button>
    </AuthScreen>
  );
}
