import { View } from "react-native";
import { useFormContext } from "react-hook-form";
import { FormInputController } from "../../components/shared";
import { Text } from "../../components/ui/text";
import type { ShopDraft } from "./shop-form";

export function Step1ShopIdentity() {
  const { control } = useFormContext<ShopDraft>();
  return (
    <View className="gap-4 py-4">
      <Text variant="heading" color="charcoal">
        Shop Identity
      </Text>
      <FormInputController
        control={control}
        name="name"
        label="Shop name"
        placeholder="Shree General Store"
        maxLength={160}
        required
      />
      <View className="gap-1">
        <FormInputController
          control={control}
          name="primaryPhone"
          label="Primary phone"
          placeholder="+919876543210"
          keyboardType="phone-pad"
          required
        />
        <Text variant="caption">
          Include the country code. Enter + followed by 8 to 15 digits.
        </Text>
      </View>
    </View>
  );
}
