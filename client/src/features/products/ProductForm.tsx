import { Keyboard, KeyboardAvoidingView, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "expo-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  createProductSchema,
  type CreateProductInput,
  type Product,
} from "@sales-app/shared";
import { FormInputController } from "../../components/shared/FormInputController";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { useEditGuard } from "../../hooks/useEditGuard";
import { useOnline } from "../../hooks/useOnline";
import { useSaveProduct } from "../../hooks/queries/useProduct";
import { ApiError, setApiErrors } from "../../lib/apiClient";

interface ProductFormProps {
  original?: Product;
  changed?: boolean;
  onSaved: (product: Product) => void;
  onCancel: () => void;
}

export function ProductForm({
  original,
  changed,
  onSaved,
  onCancel,
}: ProductFormProps) {
  const online = useOnline();
  const insets = useSafeAreaInsets();
  const save = useSaveProduct(original);
  const {
    control,
    handleSubmit,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<CreateProductInput>({
    resolver: zodResolver(createProductSchema),
    defaultValues: original
      ? { name: original.name, sellingPrice: original.sellingPrice }
      : { name: "", sellingPrice: "" },
  });

  async function submit() {
    if (isSubmitting || !online || changed) return false;
    Keyboard.dismiss();
    let saved = false;
    await handleSubmit(async (values) => {
      if (
        values.name === original?.name &&
        values.sellingPrice === original.sellingPrice
      ) {
        setError("root", {
          message: "Change the name or price before saving.",
        });
        return;
      }
      try {
        const product = await save.mutateAsync(values);
        saved = true;
        onSaved(product);
      } catch (error) {
        if (
          error instanceof ApiError &&
          error.status === 409 &&
          error.current === undefined
        ) {
          setError("name", { message: error.message });
        } else {
          setApiErrors(error, setError);
        }
      }
    })();
    return saved;
  }

  const { ConfirmationModal, handleBackPress } = useEditGuard({
    navigation: useNavigation(),
    isEditing: true,
    hasChanges: isDirty,
    standalone: !original,
    submitting: isSubmitting,
    onSave: submit,
    onDiscard: onCancel,
  });

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-canvas"
      behavior={process.env.EXPO_OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 80 }}
      >
        <View className="w-full max-w-xl self-center p-4 gap-4">
          <Text>
            {original
              ? "Changes apply to new orders. Submitted orders keep their original names and prices."
              : "Give each pack a unique name so it’s easy to find when taking an order."}
          </Text>
          <Card className="gap-5">
            <FormInputController
              name="name"
              control={control}
              label="Product name"
              placeholder="Laundry soap 1 kg pack"
              editable={!isSubmitting}
              required
            />
            <FormInputController
              name="sellingPrice"
              control={control}
              label="Selling price (INR)"
              placeholder="125.50"
              keyboardType="decimal-pad"
              editable={!isSubmitting}
              required
            />
          </Card>
          {!online && <Text role="alert">Reconnect to save this product.</Text>}
          {changed ? (
            <Text role="alert">
              This product changed. Discard your edits to review the latest
              version.
            </Text>
          ) : (
            errors.root?.message && (
              <Text accessibilityRole="alert">{errors.root.message}</Text>
            )
          )}
          <Button
            loading={isSubmitting}
            disabled={!online || changed || (!!original && !isDirty)}
            onPress={submit}
          >
            {original ? "Save Changes" : "Add Product"}
          </Button>
          <Button
            variant="secondary"
            disabled={isSubmitting}
            onPress={original ? handleBackPress : onCancel}
          >
            Cancel
          </Button>
        </View>
      </ScrollView>
      {ConfirmationModal}
    </KeyboardAvoidingView>
  );
}
