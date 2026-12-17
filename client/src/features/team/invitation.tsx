import { useState } from "react";
import { View } from "react-native";
import type { z } from "zod";
import type { Invitation, Team, inviteResponseSchema } from "@sales-app/shared";
import { ApiError } from "../../lib/apiClient";
import { useTeamActions } from "../../hooks/queries/useEmployees";
import { ShareLink } from "../../components/shared/ShareLink";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";

export type InvitationLink = z.infer<typeof inviteResponseSchema>;

function expiry(invitation: Invitation) {
  return new Date(invitation.expiresAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function InvitationReceipt({
  link,
  current,
  checking,
  unavailable,
  onDone,
}: {
  link: InvitationLink;
  current: boolean;
  checking: boolean;
  unavailable: boolean;
  onDone: () => void;
}) {
  return (
    <Card className="gap-3">
      {unavailable ? (
        <Text>Refresh Team to check this link before sharing it.</Text>
      ) : checking ? (
        <Text role="status">Checking invitation status…</Text>
      ) : current ? (
        <>
          <Text variant="heading-sm" role="heading" color="charcoal">
            Invitation ready
          </Text>
          <Text>
            Share this single-use link only with {link.email}. Copy or share it
            before closing. No email is sent.
          </Text>
          <Text>Expires {expiry(link)}</Text>
          <ShareLink kind="invitation" url={link.inviteUrl} disabled={false} />
        </>
      ) : (
        <Text role="alert">
          This invitation was accepted, replaced, revoked or expired. Check the
          team before creating a new link.
        </Text>
      )}
      <Button variant="secondary" onPress={onDone}>
        Done
      </Button>
    </Card>
  );
}

export function Invitations({
  team,
  disabled,
  onInvite,
}: {
  team: Team;
  disabled: boolean;
  onInvite: (link: InvitationLink) => void;
}) {
  const [notice, setNotice] = useState<string>();
  const actions = {
    disabled,
    onInvite,
    onNotice: setNotice,
    full: team.remainingSeats === 0,
  };
  return (
    <>
      {notice && <Text role="status">{notice}</Text>}
      <Text role="heading" variant="label-medium">
        Pending invitations ({team.invitations.length})
      </Text>
      <Text>
        Pending invitations reserve a seat. Replace a link to share it again.
      </Text>
      {team.invitations.map((invitation) => (
        <InvitationRow
          key={invitation.id}
          invitation={invitation}
          expired={false}
          {...actions}
        />
      ))}
      {team.expiredInvitations.length > 0 && (
        <>
          <Text role="heading" variant="label-medium">
            Recently expired
          </Text>
          {team.expiredInvitations.map((invitation) => (
            <InvitationRow
              key={invitation.id}
              invitation={invitation}
              expired
              {...actions}
            />
          ))}
        </>
      )}
    </>
  );
}

function InvitationRow({
  invitation,
  expired,
  full,
  disabled,
  onInvite,
  onNotice,
}: {
  invitation: Invitation;
  expired: boolean;
  full: boolean;
  disabled: boolean;
  onInvite: (link: InvitationLink) => void;
  onNotice: (message: string) => void;
}) {
  const { email, id } = invitation;
  const actions = useTeamActions();
  const [confirm, setConfirm] = useState<"resend" | "revoke">();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function submit() {
    if (!confirm || pending || disabled) return;
    setPending(true);
    setError(undefined);
    try {
      if (confirm === "resend") {
        onInvite(await actions.resend(id));
      } else {
        await actions.revoke(id);
        onNotice("Invitation revoked.");
      }
      setConfirm(undefined);
    } catch (reason) {
      const message =
        reason instanceof Error
          ? reason.message
          : "Couldn’t update the invitation.";
      if (reason instanceof ApiError && [404, 410].includes(reason.status)) {
        onNotice(
          "This invitation is no longer available. Check whether the Salesman has already joined.",
        );
        setConfirm(undefined);
      } else setError(message);
    } finally {
      setPending(false);
    }
  }

  const resendDisabled = expired && full;
  return (
    <Card className="gap-3 p-4">
      <View className="gap-1">
        <Text variant="label-medium" color="charcoal">
          {email}
        </Text>
        <Text variant="caption">
          {expired ? "Expired" : "Expires"} {expiry(invitation)}
        </Text>
      </View>
      {confirm ? (
        <>
          <Text>
            {confirm === "resend"
              ? expired
                ? "A new link will reserve a seat. Share it with this person yourself."
                : "The previous link will stop working. Share the new link with this person yourself."
              : "This invitation will be removed and its link will stop working."}
          </Text>
          {error && <Text role="alert">{error}</Text>}
          <Button
            loading={pending}
            disabled={disabled || (confirm === "resend" && resendDisabled)}
            onPress={submit}
          >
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
            className="px-4"
            disabled={disabled || resendDisabled}
            accessibilityLabel={`Replace link for ${email}`}
            onPress={() => setConfirm("resend")}
          >
            Replace link
          </Button>
          <Button
            variant="secondary"
            className="px-4"
            disabled={disabled}
            accessibilityLabel={`Revoke invite for ${email}`}
            onPress={() => setConfirm("revoke")}
          >
            Revoke
          </Button>
        </View>
      )}
    </Card>
  );
}
