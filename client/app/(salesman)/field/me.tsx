import { useState } from "react";
import { View } from "react-native";
import { TabScreen } from "../../../src/components/layout/TabScreen";
import { TabHeader } from "../../../src/components/layout/tab-header";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { Text } from "../../../src/components/ui/text";
import { InboxBell } from "../../../src/features/notifications/notification-bell";
import { SignOutDialog } from "../../../src/features/settings/sign-out-dialog";
import { useOnline } from "../../../src/hooks/useOnline";
import { useAuthStore } from "../../../src/stores/authStore";

export default function FieldAccount() {
  const user = useAuthStore((state) => state.user);
  const [confirm, setConfirm] = useState(false);
  const online = useOnline();
  if (!user) return null;

  return (
    <TabScreen
      header={
        <TabHeader title="My account">
          <InboxBell />
        </TabHeader>
      }
      contentClassName="w-full max-w-2xl self-center p-4 gap-4"
    >
      <Card className="gap-4">
        <View className="gap-1">
          <Text variant="heading-sm" color="midnight" role="heading">
            {user.username}
          </Text>
          <Text>{user.email}</Text>
        </View>
        <View className="gap-1 border-t border-stone-border pt-4">
          <Text variant="label-medium" color="midnight">
            {user.tenantName}
          </Text>
          <Text>Salesman · Active</Text>
        </View>
      </Card>
      {!online && (
        <Text role="alert">You’re offline. Reconnect to confirm sign-out.</Text>
      )}
      <Button variant="secondary" onPress={() => setConfirm(true)}>
        Sign out
      </Button>
      {confirm && <SignOutDialog onClose={() => setConfirm(false)} />}
    </TabScreen>
  );
}
