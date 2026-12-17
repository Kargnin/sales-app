import { useState } from "react";
import { randomUUID } from "expo-crypto";
import type { TenantClosure } from "@sales-app/shared";
import { ActionDialog } from "../../components/shared/ActionDialog";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { useOnline } from "../../hooks/useOnline";
import { formatTimestamp } from "../../lib/format";
import { recoverTenant } from "../../stores/authStore";
import { AuthScreen } from "../auth/auth-screen";
import { SignOutDialog } from "./sign-out-dialog";

export function ClosureRecovery({ closure }: { closure: TenantClosure }) {
  const online = useOnline();
  const [dialog, setDialog] = useState<"cancel" | "logout">();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [submissionId] = useState(randomUUID);

  async function recover(confirm: boolean) {
    if (pending || !online) return;
    setPending(true);
    setError(undefined);
    try {
      await recoverTenant(
        closure.closureId,
        confirm ? { submissionId } : "check",
      );
      if (!confirm) setDialog("cancel");
    } catch {
      setError(
        confirm
          ? "Couldn’t confirm cancellation. Check your connection and try again."
          : "Couldn’t check the closure deadline. Check your connection and try again.",
      );
    } finally {
      setPending(false);
    }
  }

  const notice = online ? error : "Connect to the internet to cancel closure.";
  return (
    <AuthScreen
      title="Business closure pending"
      subtitle="Team access and public Order links are paused. Only the original Admin can cancel during the 30-day grace period."
    >
      <Card className="gap-3">
        <Text>Requested {formatTimestamp(closure.closureRequestedAt)}</Text>
        <Text variant="heading-sm" color="midnight">
          Cancel before {formatTimestamp(closure.eraseAfter)} (local time)
        </Text>
        <Text>
          After this deadline, closure is irreversible. Eligible data is erased.
          Legally required records stay sealed outside the app until the
          obligation ends.
        </Text>
        {!dialog && notice && <Text role="alert">{notice}</Text>}
        <Button
          loading={!dialog && pending}
          disabled={!online}
          onPress={() => recover(false)}
        >
          Cancel closure
        </Button>
        <Button
          disabled={pending}
          variant="secondary"
          onPress={() => setDialog("logout")}
        >
          Sign out
        </Button>
      </Card>
      {dialog === "cancel" && (
        <ActionDialog
          pending={pending}
          hasInput={false}
          onClose={() => setDialog(undefined)}
        >
          <Text role="heading" variant="heading-sm" color="midnight">
            Cancel closure and reopen?
          </Text>
          <Text>
            Team access and public Order links resume. Old sessions stay
            revoked. Your team must sign in again.
          </Text>
          {notice && <Text role="alert">{notice}</Text>}
          <Button
            variant="secondary"
            disabled={pending}
            onPress={() => setDialog(undefined)}
          >
            Keep closure scheduled
          </Button>
          <Button
            loading={pending}
            disabled={!online}
            onPress={() => recover(true)}
          >
            Reopen business
          </Button>
        </ActionDialog>
      )}
      {dialog === "logout" && (
        <SignOutDialog onClose={() => setDialog(undefined)} />
      )}
    </AuthScreen>
  );
}
