import { useState } from "react";
import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { GOOGLE_LOCAL } from "../../lib/constants";
import { useOnline } from "../../hooks/useOnline";
import { useAuthStore } from "../../stores/authStore";
import { AuthScreen } from "./auth-screen";
import {
  discardInvitation,
  finishRedirect,
  prepareRedirect,
  storageError,
} from "./invitation";

const providers = (
  [
    { id: "google", name: "Google", variant: "secondary" },
    { id: "apple", name: "Apple", variant: "primary" },
  ] as const
).filter(({ id }) => !GOOGLE_LOCAL || id === "google");

type Provider = (typeof providers)[number]["id"];

export function LoginForm({
  invited,
  cancelled,
}: {
  invited: boolean;
  cancelled: boolean;
}) {
  const login = useAuthStore((state) => state.login);
  const online = useOnline();
  const authError = useAuthStore((state) => state.authError);
  const [pending, setPending] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(
    cancelled ? "Sign-in didn’t finish. Choose an account to try again." : null,
  );

  async function signIn(provider: Provider) {
    if (!prepareRedirect()) {
      setError(storageError);
      return;
    }
    setError(null);
    setPending(provider);
    try {
      await login(provider);
    } catch (reason) {
      setError(
        !finishRedirect()
          ? storageError
          : reason instanceof Error
            ? reason.message
            : "Please try signing in again.",
      );
    } finally {
      setPending(null);
    }
  }

  return (
    <AuthScreen
      mascot
      title={invited ? "Join your team" : "Welcome to Sales App"}
      subtitle={
        invited
          ? "Choose the account with the email address your Admin invited."
          : "Sign in to your team or set up your business."
      }
    >
      <View className="gap-3">
        {!online && <Text role="alert">Reconnect to sign in.</Text>}
        {(error || authError) && (
          <Text role="alert" className="text-center">
            {error || authError}
          </Text>
        )}
        {providers.map(({ id, name, variant }) => (
          <Button
            key={id}
            variant={variant}
            className={
              id === "google"
                ? "border border-graphite bg-surface"
                : "border border-midnight"
            }
            accessibilityLabel={`Continue with ${name}`}
            disabled={!online || pending !== null}
            loading={pending === id}
            onPress={() => signIn(id)}
          >
            {pending !== id && (
              <Text color={id === "google" ? "midnight" : "surface"}>
                <Ionicons name={`logo-${id}`} size={20} />
              </Text>
            )}
            <Text
              variant="label-medium"
              className="shrink text-center"
              color={id === "google" ? "midnight" : "surface"}
            >
              Continue with {name}
            </Text>
          </Button>
        ))}
      </View>
      {invited ? (
        <Button
          disabled={pending !== null}
          onPress={discardInvitation}
          variant="secondary"
        >
          Leave invitation
        </Button>
      ) : (
        <Text className="text-center">
          Returning? Use your original sign-in account.
        </Text>
      )}
    </AuthScreen>
  );
}
