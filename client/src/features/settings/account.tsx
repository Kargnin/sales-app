import { useState } from "react";
import { View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { AccountSecurity } from "@sales-app/shared";
import type { UseQueryResult } from "@tanstack/react-query";
import { ActionDialog } from "../../components/shared/ActionDialog";
import { LoadError } from "../../components/shared/LoadError";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { formatTimestamp } from "../../lib/format";
import { SettingField } from "./setting-field";
import { SignOutDialog } from "./sign-out-dialog";

export function AccountSettings({
  account,
  online,
  savePhone,
  revokeOthers,
  columns,
}: {
  account: UseQueryResult<AccountSecurity>;
  online: boolean;
  savePhone: (text: string) => Promise<string>;
  revokeOthers: () => Promise<void>;
  columns: boolean;
}) {
  const disabled = !online || account.isFetching || !!account.error;
  return (
    <>
      {online && account.error && (
        <LoadError
          message={
            account.data
              ? "Couldn’t refresh your profile and sessions. Showing saved details."
              : account.error.message
          }
          onRetry={account.refetch}
          retrying={account.isFetching}
        />
      )}
      {online && account.isPending && (
        <View
          accessible
          accessibilityLabel="Loading profile and sessions"
          className="h-64 rounded-10 bg-stone-border"
        />
      )}
      <View className={columns ? "gap-4 md:flex-row md:items-start" : "gap-4"}>
        {account.data && (
          <View className={columns ? "min-w-0 md:flex-1" : undefined}>
            <ProfileCard
              account={account.data}
              disabled={disabled}
              onSave={savePhone}
            />
          </View>
        )}
        <View className={columns ? "min-w-0 md:flex-1" : undefined}>
          <SessionsCard
            account={account.data}
            disabled={disabled}
            onRevoke={revokeOthers}
          />
        </View>
      </View>
    </>
  );
}

function ProfileCard({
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
          {user.role === "admin" ? "Administrator" : "Salesman · Active"}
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

function SessionsCard({
  account,
  disabled,
  onRevoke,
}: {
  account: AccountSecurity | undefined;
  disabled: boolean;
  onRevoke: () => Promise<void>;
}) {
  const [action, setAction] = useState<"here" | "others">();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const otherSessionCount = account?.otherSessionCount;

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
      {account && (
        <View className="gap-1">
          <Text variant="label-medium" color="charcoal">
            This session
          </Text>
          <Text>Signed in {formatTimestamp(account.signedInAt)}</Text>
          <Text>Expires {formatTimestamp(account.expiresAt)}</Text>
        </View>
      )}
      <Button variant="secondary" onPress={() => setAction("here")}>
        Sign out on this device
      </Button>
      {otherSessionCount !== undefined && (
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
      )}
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
