import { useState } from "react";
import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { AccountSecurity } from "@sales-app/shared";
import { ActionDialog } from "../../components/shared/ActionDialog";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { formatTimestamp } from "../../lib/format";
import { SettingField } from "./setting-field";
import { SignOutDialog } from "./sign-out-dialog";

export function ProfileCard({
  account: { user, provider },
  disabled,
  onSave,
}: {
  account: AccountSecurity;
  disabled: boolean;
  onSave: (text: string) => Promise<string>;
}) {
  const providerName = provider === "apple" ? "Apple" : "Google";
  return (
    <Card className="gap-4">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text
          variant="heading-sm"
          color="midnight"
          role="heading"
          className="shrink"
        >
          {user.username}
        </Text>
        <Text
          variant="caption"
          color="charcoal"
          className="bg-surface-recessed px-3 py-1 rounded-pill"
        >
          Administrator
        </Text>
      </View>
      <View className="gap-1 border-t border-stone-border pt-4">
        <View className="flex-row items-center gap-2">
          <Ionicons name={`logo-${provider}`} size={19} />
          <Text variant="label-medium" color="midnight" className="shrink">
            {providerName} account
          </Text>
        </View>
        <Text>{user.email}</Text>
        <Text variant="caption">
          Recover access through your linked {providerName} account.
        </Text>
      </View>
      <SettingField
        label="Phone number (optional)"
        hint="Clear the number and save to remove it."
        value={user.phone ?? ""}
        keyboardType="phone-pad"
        disabled={disabled}
        onSave={onSave}
        action="Save phone number"
        success="Phone number updated."
      />
    </Card>
  );
}

export function SessionsCard({
  account: { signedInAt, expiresAt, otherSessionCount },
  disabled,
  onRevoke,
}: {
  account: AccountSecurity;
  disabled: boolean;
  onRevoke: () => Promise<void>;
}) {
  const [action, setAction] = useState<"here" | "others">();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function revoke() {
    if (pending || disabled) return;
    setPending(true);
    setError(undefined);
    try {
      await onRevoke();
      setAction(undefined);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Couldn’t sign out other sessions.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="gap-4">
      <Text variant="heading-sm" color="midnight" role="heading">
        Sessions
      </Text>
      <View className="gap-1">
        <Text variant="label-medium" color="charcoal">
          This session
        </Text>
        <Text>Signed in {formatTimestamp(signedInAt)}</Text>
        <Text>Expires {formatTimestamp(expiresAt)}</Text>
      </View>
      <Button variant="secondary" onPress={() => setAction("here")}>
        Sign out on this device
      </Button>
      <View className="gap-3 border-t border-stone-border pt-4">
        <Text role="status" accessibilityLiveRegion="polite">
          {otherSessionCount === 0
            ? "No other active sessions."
            : otherSessionCount === 1
              ? "1 other active session"
              : `${otherSessionCount} other active sessions`}
        </Text>
        {otherSessionCount > 0 && (
          <Button
            variant="secondary"
            disabled={disabled}
            onPress={() => {
              setError(undefined);
              setAction("others");
            }}
          >
            Sign out other sessions
          </Button>
        )}
      </View>
      {action === "here" && (
        <SignOutDialog onClose={() => setAction(undefined)} />
      )}
      {action === "others" && (
        <ActionDialog
          pending={pending}
          hasInput={false}
          onClose={() => setAction(undefined)}
        >
          <Text variant="heading-sm" color="midnight" role="heading">
            Sign out everywhere else?
          </Text>
          <Text>
            All other sessions for your account will lose access immediately.
            You’ll stay signed in here and keep your Order draft.
          </Text>
          <Text>
            Other devices will need to sign in again. This cannot erase data
            already saved on them.
          </Text>
          {error && <Text role="alert">{error}</Text>}
          <Button
            variant="secondary"
            disabled={pending}
            onPress={() => setAction(undefined)}
          >
            Cancel
          </Button>
          <Button loading={pending} disabled={disabled} onPress={revoke}>
            Confirm and sign out others
          </Button>
        </ActionDialog>
      )}
    </Card>
  );
}
