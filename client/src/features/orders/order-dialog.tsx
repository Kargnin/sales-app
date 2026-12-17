import type { ReactNode } from "react";
import { KeyboardAvoidingView, Modal, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Card } from "../../components/ui/card";

export function OrderDialog({
  pending,
  hasInput,
  onClose,
  children,
}: {
  pending: boolean;
  hasInput: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent onRequestClose={() => !pending && onClose()}>
      <KeyboardAvoidingView
        behavior="padding"
        className="flex-1 bg-midnight/40"
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent:
              hasInput && process.env.EXPO_OS === "android"
                ? "flex-start"
                : "center",
            paddingHorizontal: 16,
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 16,
          }}
        >
          <Card className="w-full max-w-lg self-center gap-3">{children}</Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
