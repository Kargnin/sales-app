import { KeyboardAvoidingView, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { TabScreen } from "../../../src/components/layout/TabScreen";
import { AccessDenied } from "../../../src/components/layout/route-guard";
import { LoadError } from "../../../src/components/shared/LoadError";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { Text } from "../../../src/components/ui/text";
import {
  ProfileCard,
  SessionsCard,
} from "../../../src/features/settings/account";
import { SettingField } from "../../../src/features/settings/setting-field";
import { TenantClosureCard } from "../../../src/features/settings/tenant-closure-card";
import { useSettings } from "../../../src/hooks/queries/useSettings";
import { useAuthStore } from "../../../src/stores/authStore";

export default function SettingsScreen() {
  const {
    account,
    settings,
    online,
    denied,
    savePhone,
    saveTimeout,
    revokeOthers,
  } = useSettings();
  const businessName = useAuthStore((state) => state.user?.tenantName);
  if (denied) return <AccessDenied />;

  const refreshing = account.isFetching || settings.isFetching;
  const accountDisabled = !online || account.isFetching || !!account.error;

  return (
    <KeyboardAvoidingView
      className="flex-1"
      behavior={process.env.EXPO_OS === "ios" ? "padding" : "height"}
    >
      <TabScreen
        keyboardShouldPersistTaps="handled"
        contentClassName="w-full max-w-5xl self-center gap-4 p-4 md:p-6"
      >
        <View className="flex-row items-center justify-between gap-3">
          <Text
            variant="display"
            role="heading"
            color="midnight"
            className="flex-1"
          >
            {businessName}
          </Text>
          <Button
            accessibilityLabel="Refresh settings"
            variant="secondary"
            className="w-[48px] px-0 bg-transparent active:bg-stone-border"
            loading={refreshing}
            disabled={!online}
            onPress={() => {
              void account.refetch();
              void settings.refetch();
            }}
          >
            {!refreshing && <Ionicons name="refresh-outline" size={22} />}
          </Button>
        </View>
        {!online && (
          <Text role="alert">
            Offline. Reconnect to refresh settings and save changes.
          </Text>
        )}
        <View className="gap-4 md:flex-row md:items-start">
          <View className="gap-4 md:flex-1 min-w-0">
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
            {account.data && (
              <>
                <ProfileCard
                  account={account.data}
                  disabled={accountDisabled}
                  onSave={savePhone}
                />
                <SessionsCard
                  account={account.data}
                  disabled={accountDisabled}
                  onRevoke={revokeOthers}
                />
              </>
            )}
          </View>
          <View className="gap-4 md:flex-1 min-w-0">
            {online && settings.error && (
              <LoadError
                message={
                  settings.data
                    ? "Couldn’t refresh the Visit timeout. Showing the saved value."
                    : settings.error.message
                }
                onRetry={settings.refetch}
                retrying={settings.isFetching}
              />
            )}
            {online && settings.isPending && (
              <View
                accessible
                accessibilityLabel="Loading Visit timeout"
                className="h-64 rounded-10 bg-stone-border"
              />
            )}
            {settings.data && (
              <Card className="gap-4">
                <Text variant="heading-sm" color="midnight" role="heading">
                  Visit session timeout
                </Text>
                <Text>
                  Set how long your team can work at a Shop before the Visit
                  session ends automatically. Changes apply to new sessions
                  only.
                </Text>
                <SettingField
                  label="Timeout in minutes"
                  hint="5 to 30 whole minutes. The default is 30."
                  value={String(settings.data.visitSessionTimeoutMinutes)}
                  keyboardType="number-pad"
                  disabled={!online || settings.isFetching || !!settings.error}
                  onSave={saveTimeout}
                  action="Save timeout"
                  success="Visit timeout updated."
                />
              </Card>
            )}
            <TenantClosureCard />
          </View>
        </View>
      </TabScreen>
    </KeyboardAvoidingView>
  );
}
