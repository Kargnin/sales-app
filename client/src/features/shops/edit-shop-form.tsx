import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
} from "react-native";
import { Stack, useNavigation } from "expo-router";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  updateShopSchema,
  type Shop,
  type UpdateShopInput,
} from "@sales-app/shared";
import { Text } from "../../components/ui/text";
import { PageHeader } from "../../components/layout/page-header";
import { Button } from "../../components/ui/button";
import { useEditGuard } from "../../hooks/useEditGuard";
import { useOnline } from "../../hooks/useOnline";
import { setApiErrors } from "../../lib/apiClient";
import { Step1ShopIdentity } from "./Step1ShopIdentity";
import { Step2ShopLocation } from "./Step2ShopLocation";
import { editShopFormSchema } from "./shop-form";

export function EditShopForm({
  shop,
  correctionReason,
  changed,
  onSubmit,
  onClose,
}: {
  shop: Shop;
  correctionReason?: string | null;
  changed: boolean;
  onSubmit: (body: UpdateShopInput) => Promise<Shop>;
  onClose: () => void;
}) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const online = useOnline();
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
    if (!online || isSubmitting || changed) return false;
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
    submitting: isSubmitting,
    hasChanges: isDirty,
    onSave: save,
    onDiscard: onClose,
    navigation,
  });

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-canvas"
      behavior="padding"
      enabled={Platform.OS === "android"}
    >
      <FormProvider {...methods}>
        {correctionReason ? (
          <PageHeader title="Correct details" onBack={handleBackPress} />
        ) : (
          <Stack.Screen options={{ title: "Edit Shop" }} />
        )}
        <ScrollView
          className="flex-1 bg-canvas"
          contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
          automaticallyAdjustKeyboardInsets
        >
          <View className="px-4 max-w-xl self-center w-full gap-3">
            {correctionReason && (
              <View className="rounded-10 bg-mascot-peach p-3 mt-4 gap-1">
                <Text role="heading" variant="label-medium" color="midnight">
                  Rejection reason
                </Text>
                <Text selectable color="charcoal">
                  {correctionReason}
                </Text>
              </View>
            )}
            <Step1ShopIdentity />
            <Step2ShopLocation
              current={shop.referenceLocation}
              disabled={isSubmitting}
            />
            {changed ? (
              <>
                <Text role="alert">
                  This shop has changed. Check the latest details before editing
                  again.
                </Text>
                <Button variant="secondary" onPress={onClose}>
                  Discard edits and review shop
                </Button>
              </>
            ) : (
              <>
                {!online ? (
                  <Text role="alert">
                    You’re offline. Reconnect to save changes.
                  </Text>
                ) : (
                  errors.root?.message && (
                    <Text role="alert">{errors.root.message}</Text>
                  )
                )}
                {correctionReason && (
                  <Text>
                    Save your changes, then resubmit the shop for approval.
                  </Text>
                )}
                <Button
                  disabled={!isDirty || !online}
                  loading={isSubmitting}
                  onPress={save}
                >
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
    </KeyboardAvoidingView>
  );
}
