import { useState } from "react";
import { randomUUID } from "expo-crypto";
import { hasPermission } from "@sales-app/shared";
import { ActionDialog } from "../../components/shared/ActionDialog";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { useOnline } from "../../hooks/useOnline";
import { requestTenantClosure, useAuthStore } from "../../stores/authStore";

export function TenantClosureCard() {
  const user = useAuthStore((state) => state.user);
  const online = useOnline();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [submissionId] = useState(randomUUID);
  if (!user || !hasPermission(user.role, "tenant:close")) return null;

  async function confirm() {
    if (pending || !online) return;
    setPending(true);
    setError(undefined);
    try {
      await requestTenantClosure(submissionId);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Couldn’t confirm closure.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="gap-4">
      <Text role="heading" variant="heading-sm" color="midnight">
        Business closure
      </Text>
      <Text>
        Closing your business stops team access immediately. You have 30 days to
        cancel before closure becomes permanent.
      </Text>
      <Button
        variant="secondary"
        className="border border-mascot-peach bg-surface"
        onPress={() => {
          setError(undefined);
          setConfirming(true);
        }}
      >
        Close business
      </Button>
      {confirming && (
        <ActionDialog
          pending={pending}
          hasInput={false}
          onClose={() => setConfirming(false)}
        >
          <Text role="heading" variant="heading-sm" color="midnight">
            Close {user.tenantName}?
          </Text>
          <Text>
            Everyone signs out immediately, including you. Public Order links
            stop working. This device clears cached data and your Order draft.
          </Text>
          <Text>
            Only you can cancel during the 30-day grace period. Sign in again
            with the same Admin account to do so.
          </Text>
          <Text>
            After 30 days, closure is irreversible. Eligible data is erased.
            Records required by law stay sealed outside the app until the
            obligation ends.
          </Text>
          {!online ? (
            <Text role="alert">
              Connect to the internet to request closure.
            </Text>
          ) : (
            error && <Text role="alert">{error}</Text>
          )}
          <Button
            variant="secondary"
            disabled={pending}
            onPress={() => setConfirming(false)}
          >
            Keep business open
          </Button>
          <Button loading={pending} disabled={!online} onPress={confirm}>
            Confirm closure and sign out
          </Button>
        </ActionDialog>
      )}
    </Card>
  );
}
