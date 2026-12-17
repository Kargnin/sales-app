import { useState } from "react";
import { View } from "react-native";
import { useIsFocused } from "expo-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { OrderDetail, OrderSignatureStatus } from "@sales-app/shared";
import { FormField } from "../../components/form";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import {
  recipientSchema,
  useSignatureStatus,
  useSigningLink,
  useSigningOwner,
} from "../../hooks/queries/useOrderSigning";
import { orderDate } from "./order-labels";
import { ShareLink } from "../../components/shared/ShareLink";
import { ApiError } from "../../lib/apiClient";

const labels = {
  disabled: "Documenso signing isn’t enabled.",
  not_requested:
    "Orders are accepted on submission. Signing won’t change the cancellation window.",
  draft: "The request is incomplete. Use the original email to retry.",
  pending: "Awaiting signature",
  signed: "Signed",
  declined: "The shop owner declined to sign.",
  cancelled: "The signing request was cancelled. The order is unchanged.",
  expired: "The signing link expired.",
  failed: "Documenso couldn’t verify a signature. The order is unchanged.",
} satisfies Record<OrderSignatureStatus["status"], string>;

export function OrderSigning({
  order,
  disabled,
}: {
  order: OrderDetail;
  disabled: boolean;
}) {
  const owner = useSigningOwner(order);
  const focused = useIsFocused();
  if (!owner || !focused) return null;
  return <SigningCard key={owner} id={order.id} disabled={disabled} />;
}

function SigningCard({ id, disabled }: { id: string; disabled: boolean }) {
  const query = useSignatureStatus(id, disabled);
  const denied =
    query.error instanceof ApiError && [403, 404].includes(query.error.status);
  return (
    <Card className="gap-3">
      <Text variant="heading-sm" role="heading" color="charcoal">
        Optional signature
      </Text>
      {query.isFetching ? (
        <Text role="status">Checking signature status…</Text>
      ) : denied ? (
        <Text role="alert">
          You no longer have access to signing for this order.
        </Text>
      ) : query.isError ? (
        <>
          <Text role="alert">
            Couldn’t check the signature. The order is unchanged.
          </Text>
          <Button
            variant="secondary"
            disabled={disabled}
            onPress={() => void query.refetch()}
          >
            Retry signature check
          </Button>
        </>
      ) : query.data ? (
        <SigningActions
          key={query.dataUpdatedAt}
          result={query.data}
          disabled={disabled}
          refresh={() => void query.refetch()}
        />
      ) : (
        <Text>Signature status unavailable.</Text>
      )}
    </Card>
  );
}

function SigningActions({
  result,
  disabled,
  refresh,
}: {
  result: OrderSignatureStatus;
  disabled: boolean;
  refresh: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const { url, busy, blocked, error, getLink } = useSigningLink(
    result.orderId,
    disabled,
  );
  const status = url ? "pending" : result.status;
  const canRequest =
    !blocked &&
    (!error || editing) &&
    (status === "not_requested" || status === "draft");

  return (
    <>
      <View className="gap-1">
        <Text role="status" accessibilityLiveRegion="polite">
          {labels[status]}
        </Text>
        {result.updatedAt && !url && (
          <Text variant="caption">Updated {orderDate(result.updatedAt)}</Text>
        )}
      </View>
      {error && <Text role="alert">{error}</Text>}
      {url && (
        <>
          <Text>
            Share this private Documenso link only with the intended signer.
          </Text>
          <ShareLink kind="signing" url={url} disabled={disabled} />
        </>
      )}
      {canRequest &&
        (editing ? (
          <RecipientForm
            busy={busy}
            disabled={disabled}
            retry={!!error}
            onRequest={getLink}
            onClose={() => {
              setEditing(false);
              if (error && !disabled) refresh();
            }}
          />
        ) : (
          <Button
            variant="secondary"
            disabled={disabled}
            onPress={() => setEditing(true)}
          >
            {status === "draft"
              ? "Retry signature request"
              : "Request signature"}
          </Button>
        ))}
      {!blocked && status === "pending" && !url && (
        <Button
          variant="secondary"
          loading={busy}
          disabled={disabled}
          onPress={() => void getLink()}
        >
          Get signing link
        </Button>
      )}
      {!canRequest && status !== "disabled" && (
        <Button
          variant="secondary"
          disabled={disabled || busy}
          onPress={refresh}
        >
          Check signature status
        </Button>
      )}
    </>
  );
}

function RecipientForm({
  busy,
  disabled,
  retry,
  onRequest,
  onClose,
}: {
  busy: boolean;
  disabled: boolean;
  retry: boolean;
  onRequest: (body: { recipientEmail: string }) => Promise<void>;
  onClose: () => void;
}) {
  const { control, handleSubmit } = useForm({
    resolver: zodResolver(recipientSchema),
    defaultValues: { recipientEmail: "" },
  });
  return (
    <>
      <Text>
        Documenso uses this email to identify who can sign the submitted order
        summary. Check the address carefully. You can’t change it later.
      </Text>
      <FormField
        name="recipientEmail"
        label="Recipient email"
        control={control}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect={false}
        editable={!busy && !retry}
      />
      <Text>
        No email is sent. Share the link with the shop owner yourself.
      </Text>
      <Button
        loading={busy}
        disabled={disabled}
        onPress={handleSubmit(onRequest)}
      >
        {retry ? "Retry request" : "Create signing link"}
      </Button>
      <Button variant="secondary" disabled={busy} onPress={onClose}>
        {retry ? "Close form" : "Cancel request"}
      </Button>
    </>
  );
}
