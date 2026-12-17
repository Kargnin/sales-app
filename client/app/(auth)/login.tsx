import { Redirect, router, useLocalSearchParams } from "expo-router";
import { Button } from "../../src/components/ui/button";
import { AuthScreen } from "../../src/features/auth/auth-screen";
import {
  discardInvitation,
  useInvitation,
} from "../../src/features/auth/invitation";
import { LoginForm } from "../../src/features/auth/login-form";
import { SignupForm } from "../../src/features/auth/signup-form";
import { VerifyInvitation } from "../../src/features/auth/verify-invitation";
import { useAuthStore } from "../../src/stores/authStore";

export default function LoginScreen() {
  const { error } = useLocalSearchParams();
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const token = useInvitation((state) => state.token);
  if (error === "invitation") {
    return (
      <AuthScreen
        title="Invalid invitation"
        subtitle="Open the complete link from your Admin or ask for a new one."
      >
        <Button onPress={() => router.replace("/")}>Continue</Button>
      </AuthScreen>
    );
  }
  if (user) {
    if (!token) return <Redirect href="/" />;
    return (
      <AuthScreen
        title="Already on a team"
        subtitle={`${user.email} belongs to ${user.tenantName}. To join a new team, sign in with the invited account.`}
      >
        <Button onPress={logout}>Use a different account</Button>
        <Button onPress={discardInvitation} variant="secondary">
          Dismiss invitation
        </Button>
      </AuthScreen>
    );
  }
  if (status === "membershipRequired")
    return token ? (
      <VerifyInvitation key={token} token={token} />
    ) : (
      <SignupForm />
    );
  return <LoginForm invited={!!token} cancelled={error === "provider"} />;
}
