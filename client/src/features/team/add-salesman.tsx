import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { createEmployeeSchema, generateInviteSchema } from "@sales-app/shared";
import { useTeamActions } from "../../hooks/queries/useEmployees";
import { setApiErrors } from "../../lib/apiClient";
import { FormField } from "../../components/form";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import type { InvitationLink } from "./invitation";

type SalesmanForm = typeof createEmployeeSchema | typeof generateInviteSchema;

export function AddSalesman({
  onInvite,
  onClose,
  disabled,
  full,
}: {
  onInvite: (link: InvitationLink) => void;
  onClose: () => void;
  disabled: boolean;
  full: boolean;
}) {
  const [direct, setDirect] = useState(false);
  const [added, setAdded] = useState<string>();
  const actions = useTeamActions();
  const schema = direct ? createEmployeeSchema : generateInviteSchema;
  const {
    control,
    reset,
    getValues,
    setError,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.input<SalesmanForm>, unknown, z.output<SalesmanForm>>({
    resolver: zodResolver<
      z.input<SalesmanForm>,
      unknown,
      z.output<SalesmanForm>
    >(schema),
    defaultValues: { email: "" },
  });

  const submit = handleSubmit(async (fields) => {
    try {
      if ("username" in fields) {
        const member = await actions.create(fields);
        setAdded(member.email);
        reset({ email: "", username: "", phone: "" });
      } else {
        onInvite(await actions.invite(fields.email));
      }
    } catch (error) {
      setApiErrors(error, setError);
    }
  });

  if (added)
    return (
      <Card className="gap-3">
        <Text role="status">
          Added {added}. Access starts when they sign in with that email.
        </Text>
        <Button variant="secondary" onPress={onClose}>
          Done
        </Button>
      </Card>
    );

  return (
    <Card className="gap-4">
      <Text>
        {direct
          ? "Create a profile now. Access starts when they sign in with this email."
          : "Share a private, single-use link so they can choose their own username. No email is sent."}
      </Text>
      <FormField
        name="email"
        control={control}
        label="Google or Apple account email"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        editable={!isSubmitting}
      />
      {direct && (
        <>
          <FormField
            name="username"
            control={control}
            label="Username"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!isSubmitting}
          />
          <FormField
            name="phone"
            control={control}
            label="Phone number (optional)"
            keyboardType="phone-pad"
            editable={!isSubmitting}
          />
        </>
      )}
      {errors.root?.message && <Text role="alert">{errors.root.message}</Text>}
      {full && !errors.root && (
        <Text role="alert">
          Your plan is full. Free a seat before continuing.
        </Text>
      )}
      <Button
        disabled={disabled || full}
        loading={isSubmitting}
        onPress={submit}
      >
        {direct ? "Create profile" : "Create invitation link"}
      </Button>
      <Button
        variant="secondary"
        disabled={isSubmitting}
        onPress={() => {
          const email = getValues("email");
          reset(direct ? { email } : { email, username: "", phone: "" });
          setDirect(!direct);
        }}
      >
        {direct ? "Invite by link instead" : "Add directly instead"}
      </Button>
      <Button variant="secondary" disabled={isSubmitting} onPress={onClose}>
        Cancel
      </Button>
    </Card>
  );
}
