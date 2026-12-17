import { View } from "react-native";
import { useFormContext } from "react-hook-form";
import { FormInputController } from "../../components/shared";
import { Text } from "../../components/ui/text";
import type { ShopDraft } from "./shop-form";

export function Step1ShopIdentity() {
  const {
    control,
    formState: { isSubmitting },
  } = useFormContext<ShopDraft>();
  return (
    <View className="gap-4 py-4">
      <Text variant="heading" color="charcoal" role="heading">
        Shop Identity
      </Text>
      <FormInputController
        control={control}
        editable={!isSubmitting}
        name="name"
        label="Shop name"
        placeholder="Shree General Store"
        maxLength={160}
        required
      />
      <View className="gap-1">
        <FormInputController
          control={control}
          editable={!isSubmitting}
          name="primaryPhone"
          label="Primary phone"
          placeholder="+919876543210"
          keyboardType="phone-pad"
          required
        />
        <Text variant="caption">
          Include + and the country code, e.g. +91 98765 43210.
        </Text>
      </View>
    </View>
  );
}
