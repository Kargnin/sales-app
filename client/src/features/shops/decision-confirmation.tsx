import { useState } from "react";
import { KeyboardAvoidingView, Modal, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { shopTransitionSchemas } from "@sales-app/shared";
import { FormInput } from "../../components/shared/FormInput";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";

export function DecisionConfirmation({
  name,
  rejecting,
  pending,
  error,
  disabled,
  onCancel,
  onConfirm,
}: {
  name: string;
  rejecting: boolean;
  pending: boolean;
  error?: string;
  disabled: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState("");
  const reasonSchema = shopTransitionSchemas.reject.shape.reason;
  const valid = !rejecting || reasonSchema.safeParse(reason).success;

  return (
    <Modal transparent onRequestClose={() => !pending && onCancel()}>
      <KeyboardAvoidingView
        className="flex-1 bg-midnight/40"
        behavior="padding"
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            // Android dialogs can retain the full window when the IME opens.
            // Keep the reason and its actions together above the keyboard.
            justifyContent:
              rejecting && process.env.EXPO_OS === "android"
                ? "flex-start"
                : "center",
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 16,
          }}
          keyboardShouldPersistTaps="handled"
          className="px-4"
        >
          <Card className="w-full max-w-md self-center gap-4">
            <Text variant="heading" color="midnight" role="heading">
              {rejecting ? "Reject" : "Approve"} {name}?
            </Text>
            <Text>
              {rejecting
                ? "The registering salesman can correct and resubmit this shop. Any orders awaiting dispatch will be cancelled."
                : "Salesmen can visit this shop and place orders. Location trust stays unchanged."}
            </Text>
            {rejecting && (
              <View className="gap-1">
                <FormInput
                  multiline
                  required
                  label="Rejection reason"
                  value={reason}
                  editable={!pending}
                  maxLength={reasonSchema.maxLength ?? undefined}
                  onChangeText={setReason}
                />
                <Text variant="caption">
                  Explain what needs correcting. {reason.length}/
                  {reasonSchema.maxLength}
                </Text>
              </View>
            )}
            {error && <Text role="alert">{error}</Text>}
            <View className="flex-row flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                className="px-4"
                disabled={pending}
                onPress={onCancel}
              >
                Cancel
              </Button>
              <Button
                className="px-4"
                loading={pending}
                disabled={!valid || disabled}
                onPress={() => onConfirm(reason)}
              >
                {rejecting ? "Confirm rejection" : "Confirm approval"}
              </Button>
            </View>
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
