import { KeyboardAvoidingView } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { TabScreen } from "../../../src/components/layout/TabScreen";
import { AccessDenied } from "../../../src/components/layout/route-guard";
import { TabHeader } from "../../../src/components/layout/tab-header";
import { Button } from "../../../src/components/ui/button";
import { Text } from "../../../src/components/ui/text";
import { InboxBell } from "../../../src/features/notifications/notification-bell";
import { AccountSettings } from "../../../src/features/settings/account";
import { useSettings } from "../../../src/hooks/queries/useSettings";
import { useAuthStore } from "../../../src/stores/authStore";

export default function FieldAccount() {
  const { account, online, denied, savePhone, revokeOthers } = useSettings();
  const businessName = useAuthStore((state) => state.user?.tenantName);
  if (denied) return <AccessDenied />;

  return (
    <KeyboardAvoidingView
      className="flex-1"
      behavior={process.env.EXPO_OS === "ios" ? "padding" : "height"}
    >
      <TabScreen
        header={
          <TabHeader title="My account" subtitle={businessName}>
            <Button
              accessibilityLabel="Refresh account"
              variant="secondary"
              className="w-[48px] px-0 bg-transparent active:bg-stone-border"
              loading={account.isFetching}
              disabled={!online}
              onPress={() => void account.refetch()}
            >
              {!account.isFetching && (
                <Ionicons name="refresh-outline" size={22} />
              )}
            </Button>
            <InboxBell />
          </TabHeader>
        }
        keyboardShouldPersistTaps="handled"
        contentClassName="w-full max-w-5xl self-center p-4 md:p-6 gap-4"
      >
        {!online && (
          <Text role="alert">
            You’re offline. Reconnect to refresh your account, save changes or
            confirm sign-out.
          </Text>
        )}
        <AccountSettings
          account={account}
          online={online}
          savePhone={savePhone}
          revokeOthers={revokeOthers}
          columns
        />
      </TabScreen>
    </KeyboardAvoidingView>
  );
}
