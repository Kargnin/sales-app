import { Keyboard, ScrollView, View } from "react-native";
import { Stack, useNavigation } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  updateShopSchema,
  type Shop,
  type UpdateShopInput,
} from "@sales-app/shared";
import { Text } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { useEditGuard } from "../../hooks/useEditGuard";
import { setApiErrors } from "../../lib/apiClient";
import { Step1ShopIdentity } from "./Step1ShopIdentity";
import { Step2ShopLocation } from "./Step2ShopLocation";
import { editShopFormSchema } from "./shop-form";

export function EditShopForm({
  shop,
  changed,
  onSubmit,
  onClose,
}: {
  shop: Shop;
  changed: boolean;
  onSubmit: (body: UpdateShopInput) => Promise<Shop>;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const methods = useForm({
    resolver: zodResolver(editShopFormSchema),
    defaultValues: {
      name: shop.name,
      primaryPhone: shop.primaryPhone,
      addressLine: shop.addressLine ?? "",
    },
  });
  const {
    handleSubmit,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = methods;

  const save = async () => {
    if (isSubmitting || changed) return false;
    Keyboard.dismiss();
    let saved = false;
    await handleSubmit(
      async ({ name, primaryPhone, addressLine, referenceLocation }) => {
        const changes = {
          ...(name !== shop.name && { name }),
          ...(primaryPhone !== shop.primaryPhone && { primaryPhone }),
          ...(addressLine !== shop.addressLine && { addressLine }),
          ...(referenceLocation && { referenceLocation }),
        };
        if (!Object.keys(changes).length) {
          setError("root", { message: "Change a shop detail before saving." });
          return;
        }
        try {
          await onSubmit(
            updateShopSchema.parse({
              expectedVersion: shop.version,
              ...changes,
            }),
          );
          saved = true;
          onClose();
        } catch (error) {
          setApiErrors(error, setError);
        }
      },
    )();
    return saved;
  };

  const { ConfirmationModal, handleBackPress } = useEditGuard({
    isEditing: true,
    hasChanges: isDirty,
    onSave: save,
    onDiscard: onClose,
    navigation,
  });

  return (
    <FormProvider {...methods}>
      <Stack.Screen options={{ title: "Edit Shop" }} />
      <ScrollView
        className="flex-1 bg-canvas"
        contentContainerStyle={{ paddingBottom: insets.bottom + 84 }}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
      >
        <View className="px-4 max-w-xl self-center w-full gap-3">
          <Step1ShopIdentity />
          <Step2ShopLocation
            current={shop.referenceLocation}
            disabled={isSubmitting}
          />
          {changed ? (
            <>
              <Text role="alert">
                This shop has changed. Your edits haven’t been applied. Review
                the latest details before editing again.
              </Text>
              <Button variant="secondary" onPress={onClose}>
                Discard edits and review shop
              </Button>
            </>
          ) : (
            <>
              {errors.root?.message && (
                <Text role="alert">{errors.root.message}</Text>
              )}
              <Button disabled={!isDirty} loading={isSubmitting} onPress={save}>
                Save changes
              </Button>
              <Button
                variant="secondary"
                disabled={isSubmitting}
                onPress={handleBackPress}
              >
                Cancel
              </Button>
            </>
          )}
        </View>
      </ScrollView>

      {ConfirmationModal}
    </FormProvider>
  );
}
