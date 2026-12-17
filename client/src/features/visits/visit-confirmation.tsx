import { useState } from "react";
import { View } from "react-native";
import {
  visitForceCloseCommandSchema,
  visitReviewCommandSchema,
  type AdminVisitDetail,
} from "@sales-app/shared";
import { ActionDialog } from "../../components/shared/ActionDialog";
import { FormInput } from "../../components/shared/FormInput";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import type { VisitAction } from "../../hooks/queries/useVisits";

const messages = {
  accept: {
    title: "Accept visit?",
    effect:
      "The visit will show as accepted by Admin. Only automatic checks can verify GPS.",
    confirm: "Confirm acceptance",
  },
  reject: {
    title: "Reject visit?",
    effect: "The rejection and your reason will stay in the visit history.",
    confirm: "Confirm rejection",
  },
  "force-close": {
    title: "Force-close session?",
    effect:
      "This releases the shop and notifies the Salesman. The visit stays incomplete. Late work will need review.",
    confirm: "Confirm force-close",
  },
};

export function VisitConfirmation({
  visit,
  action,
  pending,
  disabled,
  error,
  onClose,
  onSubmit,
}: {
  visit: AdminVisitDetail;
  action: VisitAction;
  pending: boolean;
  disabled: boolean;
  error?: string;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const schema =
    action === "force-close"
      ? visitForceCloseCommandSchema.shape.reason
      : visitReviewCommandSchema.shape.reason;
  const valid = schema.safeParse(reason);
  const message = messages[action];
  return (
    <ActionDialog hasInput pending={pending} onClose={onClose}>
      <Text role="heading" variant="heading" color="midnight">
        {message.title}
      </Text>
      <Text variant="label-medium">
        {visit.shopName} · {visit.salesmanName}
      </Text>
      <Text>{message.effect}</Text>
      {visit.lateCompletedAt && <Text>The session will stay closed.</Text>}
      {visit.order?.activeHolds.includes("visit_review") && (
        <Text>
          {visit.order.cancelledAt
            ? "The linked order will stay cancelled."
            : action === "accept"
              ? "Only the visit review hold will be released. Other holds remain."
              : "The order will stay on hold until you review it separately. Other holds remain."}
        </Text>
      )}
      <FormInput
        label="Reason"
        required
        multiline
        value={reason}
        onChangeText={setReason}
        editable={!pending}
        maxLength={schema.maxLength ?? undefined}
      />
      {error && <Text role="alert">{error}</Text>}
      <View className="flex-row flex-wrap justify-end gap-2">
        <Button
          variant="secondary"
          className="px-4"
          disabled={pending}
          onPress={onClose}
        >
          Go back
        </Button>
        <Button
          className="px-4"
          disabled={disabled || !valid.success}
          loading={pending}
          onPress={() => {
            if (valid.success) onSubmit(valid.data);
          }}
        >
          {message.confirm}
        </Button>
      </View>
    </ActionDialog>
  );
}
