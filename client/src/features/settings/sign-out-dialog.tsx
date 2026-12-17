import { ActionDialog } from "../../components/shared/ActionDialog";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { useAuthStore } from "../../stores/authStore";

export function SignOutDialog({ onClose }: { onClose: () => void }) {
  const logout = useAuthStore((state) => state.logout);
  const closing = useAuthStore((state) => state.status === "tenantClosing");
  return (
    <ActionDialog pending={false} hasInput={false} onClose={onClose}>
      <Text variant="heading-sm" color="midnight" role="heading">
        Sign out on this device?
      </Text>
      <Text>
        {closing
          ? "This ends your recovery session on this device. Closure stays scheduled. Sign in again before the deadline to cancel it."
          : "This clears cached business data and your unfinished Order draft on this device. Other sessions stay signed in."}
      </Text>
      <Button variant="secondary" onPress={onClose}>
        Cancel
      </Button>
      <Button onPress={logout}>Confirm sign-out</Button>
    </ActionDialog>
  );
}
