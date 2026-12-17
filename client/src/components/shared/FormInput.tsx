import { useState, type Ref } from "react";
import { View, TextInput, type KeyboardTypeOptions } from "react-native";
import { cn } from "../../lib/utils";
import { Text } from "../ui/text";
import { useThemeColor } from "../ui/use-theme-color";

interface FormInputProps {
  ref?: Ref<TextInput>;
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  error?: string;
  multiline?: boolean;
  keyboardType?: KeyboardTypeOptions;
  required?: boolean;
  /** Max character length. Allows soft truncation without losing typed content. */
  maxLength?: number;
  editable?: boolean;
  icon?: React.ReactNode;
  /** Called when the field loses focus (for react-hook-form integration). */
  onBlur?: () => void;
}

export function FormInput({
  ref,
  label,
  value,
  onChangeText,
  placeholder,
  error,
  multiline,
  keyboardType,
  required,
  maxLength,
  editable = true,
  icon,
  onBlur,
}: FormInputProps) {
  const [isFocused, setIsFocused] = useState(false);

  return (
    <View className="gap-1.5">
      {/* Label row */}
      {label ? (
        <View className="flex-row items-center gap-0.5">
          <Text variant="label-medium" color="charcoal" className="shrink">
            {label}
          </Text>
          {required && (
            <Text variant="caption" color="ember" className="ml-0.5">
              *
            </Text>
          )}
        </View>
      ) : null}

      {/* Input container */}
      <View
        className={cn(
          "bg-surface border rounded-lg px-3 flex-row items-center",
          multiline
            ? "min-h-[100px] py-3 items-start"
            : "min-h-[48px] justify-center",
          error
            ? "border-ember-orange"
            : isFocused
              ? "border-midnight"
              : "border-ash",
        )}
      >
        {icon && <View className="mr-2.5 justify-center">{icon}</View>}
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error || (required ? "Required" : undefined)}
          className={cn(
            "flex-1 font-body text-[15px] text-charcoal leading-[22.05px] p-0",
            multiline ? "min-h-[72px]" : "min-h-[48px]",
            !editable && "opacity-60",
          )}
          placeholder={placeholder}
          placeholderTextColor={useThemeColor("graphite")}
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setIsFocused(true)}
          onBlur={() => {
            setIsFocused(false);
            onBlur?.();
          }}
          multiline={multiline}
          textAlignVertical={multiline ? "top" : "center"}
          keyboardType={keyboardType}
          maxLength={maxLength}
          editable={editable}
        />
      </View>

      {/* Error message */}
      {error ? (
        <View className="flex-row items-center gap-1">
          <Text
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            variant="caption"
            color="charcoal"
            className="flex-1"
          >
            {error}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
