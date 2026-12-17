import { useEffect, useState } from "react";
import { View } from "react-native";
import {
  updateProfileSchema,
  type Salesman,
  type UpdateEmployeeInput,
} from "@sales-app/shared";
import { FormInput } from "../../components/shared/FormInput";
import { Text } from "../../components/ui/text";
import { Card } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { AccessStatus } from "./salesman";

type Action = "phone" | "activate" | "deactivate" | "offboard";
type Edit = Omit<UpdateEmployeeInput, "submissionId"> | "offboard";

const confirmLabels = {
  phone: "Save phone number",
  activate: "Confirm activation",
  deactivate: "Confirm deactivation",
  offboard: "Confirm permanent offboarding",
};

export function SalesmanProfile({
  member,
  disabled,
  busy,
  error,
  onReset,
  onChange,
}: {
  member: Salesman;
  disabled: boolean;
  busy: boolean;
  error?: string;
  onReset: () => void;
  onChange: (edit: Edit, onSaved?: (current: Salesman) => void) => void;
}) {
  const [action, setAction] = useState<Action>();
  const [saved, setSaved] = useState<{
    status: Salesman["status"];
    message: string;
  }>();
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState<string>();
  const active = member.status === "active";

  useEffect(() => {
    setSaved((notice) =>
      notice?.status === member.status ? notice : undefined,
    );
  }, [member.status]);

  function select(next?: Action) {
    onReset();
    setSaved(undefined);
    setPhoneError(undefined);
    setPhone(member.phone ?? "");
    setAction(next);
  }

  function save() {
    if (!action || disabled) return;
    if (action === "phone") {
      const parsed = updateProfileSchema.shape.phone.safeParse(
        phone.trim() || null,
      );
      if (!parsed.success) {
        setPhoneError(parsed.error.issues[0].message);
        return;
      }
      onChange({ phone: parsed.data }, (current) => {
        setAction(undefined);
        setSaved({
          status: current.status,
          message:
            current.phone === parsed.data
              ? "Phone number updated."
              : "The phone number has changed. Check the current number.",
        });
      });
    } else if (action === "offboard") {
      onChange("offboard");
    } else {
      const requested = action === "activate" ? "active" : "inactive";
      onChange({ status: requested }, ({ status }) => {
        setAction(undefined);
        // A retry returns the latest profile, even after another access change.
        setSaved({
          status,
          message:
            status === "inactive"
              ? "The profile is inactive. Access has ended."
              : requested === "inactive"
                ? "The profile is currently enabled. Review access before trying again."
                : "Profile enabled. Sign-in is required for access.",
        });
      });
    }
  }

  return (
    <>
      <View className="items-center gap-2">
        <Text
          variant="display"
          color="midnight"
          role="heading"
          className="text-center"
        >
          {member.username}
        </Text>
        <AccessStatus member={member} />
      </View>
      <Card className="gap-3">
        <View>
          <Text variant="caption">Sign-in email</Text>
          <Text variant="label-medium" color="charcoal">
            {member.email}
          </Text>
        </View>
        <Text>
          {member.joinedBy === "invitation"
            ? "Invitation accepted"
            : "Added directly"}{" "}
          ·{" "}
          {new Date(member.createdAt).toLocaleDateString(undefined, {
            dateStyle: "medium",
          })}
        </Text>
        {member.pendingActivation && (
          <Text>
            This Salesman still needs to sign in with the matching Google or
            Apple account.
          </Text>
        )}
        {action === "phone" ? (
          <>
            <FormInput
              label="Phone number (optional)"
              value={phone}
              onChangeText={(value) => {
                setPhone(value);
                setPhoneError(undefined);
              }}
              keyboardType="phone-pad"
              editable={!busy}
              error={phoneError}
            />
            <Text variant="caption">Clear the number to remove it.</Text>
          </>
        ) : (
          <View>
            <Text variant="caption">Phone number</Text>
            <Text variant="label-medium" color="charcoal">
              {member.phone ?? "Not provided"}
            </Text>
          </View>
        )}
        {!action && (
          <Button
            variant="secondary"
            disabled={disabled}
            onPress={() => select("phone")}
          >
            Edit phone number
          </Button>
        )}
      </Card>
      {saved?.status === member.status && (
        <Text role="status" accessibilityLiveRegion="polite">
          {saved.message}
        </Text>
      )}
      {!action ? (
        <>
          <Button
            disabled={disabled}
            onPress={() => select(active ? "deactivate" : "activate")}
          >
            {active ? "Deactivate Salesman" : "Activate Salesman"}
          </Button>
          <View className="gap-2 border-t border-stone-border pt-4">
            <Text>
              Only offboard someone who has left permanently. This can’t be
              undone.
            </Text>
            <Button
              disabled={disabled}
              variant="secondary"
              onPress={() => select("offboard")}
            >
              Permanently offboard
            </Button>
          </View>
        </>
      ) : (
        <View className="gap-3">
          {action === "offboard" && (
            <Card className="gap-2 border-ember-orange">
              <Text variant="heading-sm" role="heading" color="charcoal">
                Permanently offboard {member.username}?
              </Text>
              <Text>
                Access ends immediately. Personal details will be removed from
                the account. Business records keep an anonymous reference. You
                can’t reactivate this profile.
              </Text>
            </Card>
          )}
          {action === "deactivate" && (
            <Text>
              Access ends immediately and the seat becomes available. You can
              reactivate this profile later.
            </Text>
          )}
          {action === "activate" && (
            <Text>
              Activation uses one seat. This Salesman must sign in again with
              the matching Google or Apple account.
            </Text>
          )}
          {error && <Text role="alert">{error}</Text>}
          <Button variant="secondary" disabled={busy} onPress={() => select()}>
            Cancel
          </Button>
          <Button loading={busy} disabled={disabled} onPress={save}>
            {confirmLabels[action]}
          </Button>
        </View>
      )}
    </>
  );
}
