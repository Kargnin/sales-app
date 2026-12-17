import {
  Controller,
  type Control,
  type FieldValues,
  type Path,
} from "react-hook-form";
import {
  View,
  TextInput,
  type TextInputProps,
  type KeyboardTypeOptions,
} from "react-native";
import { Text } from "../ui/text";

interface FormFieldProps<T extends FieldValues, Output> {
  name: Path<T>;
  control: Control<T, unknown, Output>;
  label: string;
  keyboardType?: KeyboardTypeOptions;
  editable?: boolean;
  autoCapitalize?: TextInputProps["autoCapitalize"];
  autoComplete?: TextInputProps["autoComplete"];
  autoCorrect?: boolean;
}

export function FormField<T extends FieldValues, Output>({
  name,
  control,
  label,
  keyboardType,
  editable,
  autoCapitalize,
  autoComplete,
  autoCorrect,
}: FormFieldProps<T, Output>) {
  return (
    <Controller
      name={name}
      control={control}
      render={({
        field: { onChange, onBlur, value },
        fieldState: { error },
      }) => (
        <View className="gap-1.5">
          <Text variant="label-medium" color="charcoal">
            {label}
          </Text>
          <View
            className={`flex-row items-center bg-surface border rounded-10 min-h-12 px-4 focus-within:border-midnight ${
              error ? "border-ember-orange" : "border-ash"
            }`}
          >
            <TextInput
              className="flex-1 min-w-0 min-h-[48px] font-body text-[15px] text-charcoal py-3"
              accessibilityLabel={label}
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              keyboardType={keyboardType}
              editable={editable}
              autoCapitalize={autoCapitalize}
              autoComplete={autoComplete}
              autoCorrect={autoCorrect}
            />
          </View>
          {error && (
            <Text variant="caption" color="charcoal" accessibilityRole="alert">
              {error.message}
            </Text>
          )}
        </View>
      )}
    />
  );
}
