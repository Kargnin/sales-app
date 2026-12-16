import { useState } from "react";
import { View } from "react-native";
import { setStringAsync } from "expo-clipboard";
import type { z } from "zod";
import type { Invitation, inviteResponseSchema } from "@sales-app/shared";
import { useTeamActions } from "../../hooks/queries/useEmployees";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";

export type InvitationLink = z.infer<typeof inviteResponseSchema>;

export function InvitationReceipt({
  link,
  onDone,
}: {
  link: InvitationLink;
  onDone: () => void;
}) {
  const [state, setState] = useState<"ready" | "copying" | "copied" | "failed">(
    "ready",
  );

  async function copy() {
    setState("copying");
    try {
      setState((await setStringAsync(link.inviteUrl)) ? "copied" : "failed");
    } catch {
      setState("failed");
    }
  }

  return (
    <View className="gap-3">
      <Text variant="heading-sm" role="heading">
        Invitation ready
      </Text>
      <Text>
        Share this link only with {link.email}. Copy it before closing this
        screen.
      </Text>
      {state === "failed" && (
        <Text role="alert">
          Couldn’t copy. Allow clipboard access and try again.
        </Text>
      )}
      {state === "copied" && <Text role="status">Link copied</Text>}
      <Button loading={state === "copying"} onPress={copy}>
        Copy invitation link
      </Button>
      <Button
        variant="secondary"
        disabled={state === "copying"}
        onPress={onDone}
      >
        Done
      </Button>
    </View>
  );
}

export function PendingInvitation({ invitation }: { invitation: Invitation }) {
  const { email, id, expiresAt } = invitation;
  const actions = useTeamActions();
  const [link, setLink] = useState<InvitationLink>();
  const [confirm, setConfirm] = useState<"resend" | "revoke">();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [revoked, setRevoked] = useState(false);

  async function submit() {
    setPending(true);
    setError(undefined);
    try {
      if (confirm === "resend") {
        setLink(await actions.resend(id));
      } else {
        await actions.revoke(id);
        setRevoked(true);
      }
      setConfirm(undefined);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Couldn’t update the invitation.",
      );
    } finally {
      setPending(false);
    }
  }

  if (revoked) return <Text role="status">Invitation revoked</Text>;
  return (
    <Card className="gap-3">
      {link ? (
        <InvitationReceipt link={link} onDone={() => setLink(undefined)} />
      ) : (
        <>
          <View className="gap-1">
            <Text variant="label-medium" color="charcoal">
              {email}
            </Text>
            <Text>
              Expires{" "}
              {new Date(expiresAt).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </Text>
          </View>
          {confirm ? (
            <>
              <Text>
                {confirm === "resend"
                  ? "The previous link will stop working. Share the new link with this person."
                  : "This link will stop working immediately."}
              </Text>
              {error && <Text role="alert">{error}</Text>}
              <Button loading={pending} onPress={submit}>
                {confirm === "resend"
                  ? "Create replacement link"
                  : "Revoke invitation"}
              </Button>
              <Button
                variant="secondary"
                disabled={pending}
                onPress={() => {
                  setConfirm(undefined);
                  setError(undefined);
                }}
              >
                Cancel
              </Button>
            </>
          ) : (
            <View className="flex-row flex-wrap gap-2">
              <Button
                variant="secondary"
                accessibilityLabel={`Replace link for ${email}`}
                onPress={() => setConfirm("resend")}
              >
                Replace link
              </Button>
              <Button
                variant="secondary"
                accessibilityLabel={`Revoke invite for ${email}`}
                onPress={() => setConfirm("revoke")}
              >
                Revoke
              </Button>
            </View>
          )}
        </>
      )}
    </Card>
  );
}
