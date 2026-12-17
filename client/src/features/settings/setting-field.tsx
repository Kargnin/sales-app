import { useState } from "react";
import { Keyboard, View, type KeyboardTypeOptions } from "react-native";
import { FormInput } from "../../components/shared/FormInput";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";

// Keep edits separate from the last acknowledged value across refreshes and retries.
export function SettingField({
  label,
  hint,
  keyboardType,
  value,
  action,
  success,
  disabled,
  onSave,
}: {
  label: string;
  hint: string;
  keyboardType: KeyboardTypeOptions;
  value: string;
  action: string;
  success: string;
  disabled: boolean;
  onSave: (text: string) => Promise<string>;
}) {
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string>();

  function change(text?: string) {
    setDraft(text);
    setError(undefined);
    setSaved(undefined);
  }

  async function save() {
    if (saving || disabled || draft === undefined) return;
    Keyboard.dismiss();
    setSaving(true);
    setError(undefined);
    try {
      const requested = draft.trim();
      const current = await onSave(requested);
      if (current === requested) {
        setSaved(current);
        setDraft(undefined);
      } else {
        setError("A newer change was saved. Cancel to see the current value.");
      }
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Couldn’t save. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <View className="gap-3">
      <View className="gap-1">
        <FormInput
          label={label}
          keyboardType={keyboardType}
          value={draft ?? value}
          onChangeText={change}
          editable={!saving}
          error={error}
        />
        {!error && <Text variant="caption">{hint}</Text>}
      </View>
      {saved === value && (
        <Text role="status" accessibilityLiveRegion="polite">
          {success}
        </Text>
      )}
      <View className="flex-row flex-wrap gap-2">
        {draft !== undefined && (
          <Button
            disabled={saving}
            variant="secondary"
            className="grow px-4"
            accessibilityLabel={`Cancel changes to ${label}`}
            onPress={() => change()}
          >
            Cancel
          </Button>
        )}
        <Button
          className="grow px-4"
          loading={saving}
          disabled={disabled || draft === undefined || draft.trim() === value}
          onPress={save}
        >
          {action}
        </Button>
      </View>
    </View>
  );
}
