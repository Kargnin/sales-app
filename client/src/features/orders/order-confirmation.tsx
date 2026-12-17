import { useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  orderTransitionSchemas,
  type AdminOrderDetail,
  type FulfilmentStage,
  type OrderTransitionAction,
} from "@sales-app/shared";
import { FormInput } from "../../components/shared/FormInput";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import type { OrderDecision } from "../../hooks/queries/useOrderTransition";
import { formatCurrency } from "../../lib/format";
import { stageLabels } from "./order-labels";

export const actionLabels = {
  "start-preparing": "Start preparing",
  "ready-for-dispatch": "Mark ready for dispatch",
  dispatch: "Mark dispatched",
  deliver: "Mark delivered",
  "correct-fulfilment": "Correct fulfilment",
  "release-for-fulfilment": "Release for fulfilment",
  "approve-cancellation": "Approve cancellation",
  "reject-cancellation": "Reject cancellation",
  cancel: "Cancel order",
} satisfies Record<OrderTransitionAction, string>;

const warnings = {
  "start-preparing":
    "Start when work begins. The retailer can then only request cancellation within the remaining window.",
  "ready-for-dispatch":
    "Confirm the goods are ready and still at the warehouse.",
  dispatch:
    "Confirm the goods have physically left the warehouse or been picked up. This closes cancellation for everyone.",
  deliver: "Confirm the retailer has received the goods.",
  "correct-fulfilment":
    "Only fix a recording mistake. Returns and failed deliveries are separate issues. History stays visible. This won’t reverse payments, refunds or notifications, or reopen retailer cancellation rights.",
  "release-for-fulfilment":
    "Remove only the order review hold. The visit stays rejected and other holds remain.",
  "reject-cancellation":
    "Keep the order at its current stage. This releases only the cancellation hold.",
  "approve-cancellation":
    "Approve the retailer’s request and cancel the whole order. This cannot be undone.",
  cancel:
    "Cancel the whole order only if the goods haven’t left the warehouse. This cannot be undone.",
};

const confirmLabels = {
  "start-preparing": "Confirm preparation",
  "ready-for-dispatch": "Confirm ready",
  dispatch: "Confirm dispatch",
  deliver: "Confirm delivery",
  "correct-fulfilment": "Confirm correction",
  "release-for-fulfilment": "Confirm release",
  "approve-cancellation": "Approve and cancel order",
  "reject-cancellation": "Confirm rejection",
  cancel: "Confirm cancellation",
};

const reasonSchema = orderTransitionSchemas.cancel.shape.reason;
export const stages =
  orderTransitionSchemas["correct-fulfilment"].shape.targetStage.options;

export function OrderConfirmation({
  order,
  action,
  pending,
  disabled,
  error,
  onClose,
  onSubmit,
}: {
  order: AdminOrderDetail;
  action: OrderTransitionAction;
  pending: boolean;
  disabled: boolean;
  error?: string;
  onClose: () => void;
  onSubmit: (decision: OrderDecision) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 440 || fontScale > 1.3;
  const [reason, setReason] = useState("");
  const [target, setTarget] = useState<FulfilmentStage>();
  const [confirmed, setConfirmed] = useState(false);
  const correct = action === "correct-fulfilment";
  const cancelling = action === "cancel" || action === "approve-cancellation";
  const needsReason = "reason" in orderTransitionSchemas[action].shape;
  const valid =
    (!needsReason || reasonSchema.safeParse(reason).success) &&
    (!correct || (target && confirmed));

  function confirm() {
    if (disabled || pending || !valid) return;
    const expectedVersion = order.version;
    if (correct) {
      if (!target) return;
      onSubmit({
        action,
        expectedVersion,
        reason,
        expectedStage: order.fulfilmentStage,
        targetStage: target,
        confirmed: true,
      });
    } else if (
      action === "start-preparing" ||
      action === "ready-for-dispatch" ||
      action === "dispatch" ||
      action === "deliver"
    ) {
      onSubmit({ action, expectedVersion });
    } else {
      onSubmit({ action, expectedVersion, reason });
    }
  }

  return (
    <Modal transparent onRequestClose={() => !pending && onClose()}>
      <KeyboardAvoidingView
        behavior="padding"
        className="flex-1 bg-midnight/40"
      >
        <ScrollView
          className="px-4"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent:
              needsReason && process.env.EXPO_OS === "android"
                ? "flex-start"
                : "center",
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 16,
          }}
        >
          <Card className="w-full max-w-lg self-center gap-3">
            <Text role="heading" variant="heading" color="midnight">
              {actionLabels[action]}?
            </Text>
            <Text variant="label-medium">
              {order.shopName} · {formatCurrency(order.totalAmount)}
            </Text>
            <Text>Current stage · {stageLabels[order.fulfilmentStage]}</Text>
            <Text>{warnings[action]}</Text>
            {action === "cancel" && order.cancellationRequest === "pending" && (
              <Text>
                This closes the retailer’s request without approving it.
              </Text>
            )}
            {cancelling && order.paidAmount !== "0.00" && (
              <Text variant="label-medium" color="midnight">
                Return {formatCurrency(order.paidAmount)} to the retailer
                separately. Cancellation won’t send a refund.
              </Text>
            )}
            {correct && (
              <View className="gap-2">
                <Text variant="label-medium">Actual stage</Text>
                <View className="flex-row flex-wrap gap-2" role="radiogroup">
                  {stages
                    .filter((stage) => stage !== order.fulfilmentStage)
                    .map((stage) => (
                      <Button
                        key={stage}
                        role="radio"
                        accessibilityState={{
                          checked: target === stage,
                          disabled: pending,
                        }}
                        disabled={pending}
                        variant={target === stage ? "primary" : "secondary"}
                        className="basis-[45%] grow px-2"
                        onPress={() => {
                          setTarget(stage);
                          setConfirmed(false);
                        }}
                      >
                        {stageLabels[stage]}
                      </Button>
                    ))}
                </View>
              </View>
            )}
            {needsReason && (
              <FormInput
                label="Reason"
                required
                multiline
                value={reason}
                editable={!pending}
                maxLength={reasonSchema.maxLength ?? undefined}
                onChangeText={setReason}
              />
            )}
            {correct && target && (
              <Pressable
                role="checkbox"
                accessibilityState={{ checked: confirmed, disabled: pending }}
                disabled={pending}
                onPress={() => setConfirmed(!confirmed)}
                className="min-h-[48px] flex-row items-center gap-3 active:opacity-70"
              >
                <View className="h-6 w-6 rounded border border-graphite items-center justify-center">
                  {confirmed && (
                    <View className="h-4 w-4 rounded-sm bg-midnight" />
                  )}
                </View>
                <Text className="flex-1" variant="label-medium">
                  I confirm the actual stage is {stageLabels[target]}.
                </Text>
              </Pressable>
            )}
            {error && <Text role="alert">{error}</Text>}
            <View
              className={
                compact ? "gap-2" : "flex-row flex-wrap justify-end gap-2"
              }
            >
              <Button
                variant="secondary"
                className="px-4"
                disabled={pending}
                onPress={onClose}
              >
                Go back
              </Button>
              <Button
                disabled={disabled || !valid}
                className="px-4"
                loading={pending}
                onPress={confirm}
              >
                {confirmLabels[action]}
              </Button>
            </View>
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
