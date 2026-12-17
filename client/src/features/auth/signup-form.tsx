import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import {
  registerBusinessSchema,
  registerSalesmanSchema,
} from "@sales-app/shared";
import { FormField } from "../../components/form";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { useAuthStore } from "../../stores/authStore";
import { setApiErrors } from "../../lib/apiClient";
import { useOnline } from "../../hooks/useOnline";
import { AuthScreen } from "./auth-screen";
import { discardInvitation } from "./invitation";

export function SignupForm({
  invitation,
}: {
  invitation?: { token: string; tenantName: string };
}) {
  const register = useAuthStore((state) => state.register);
  const registerSalesman = useAuthStore((state) => state.registerSalesman);
  const logout = useAuthStore((state) => state.logout);
  const online = useOnline();
  const schema = invitation ? registerSalesmanSchema : registerBusinessSchema;
  const {
    control,
    handleSubmit,
    setError,
    formState: { isSubmitting, errors },
  } = useForm({
    resolver: zodResolver<
      z.input<typeof schema>,
      unknown,
      z.output<typeof schema>
    >(schema),
    defaultValues: {
      ...(invitation ? { token: invitation.token } : { businessName: "" }),
      username: "",
      phone: "",
    },
  });

  const submit = handleSubmit(async (fields) => {
    try {
      if ("token" in fields) {
        await registerSalesman(fields);
        discardInvitation();
      } else {
        await register(fields);
      }
    } catch (error) {
      setApiErrors(error, setError);
    }
  });

  return (
    <AuthScreen
      title={
        invitation ? `Join ${invitation.tenantName}` : "Create your business"
      }
      subtitle={
        invitation
          ? "Choose your username to join the team as a Salesman."
          : "You’ll be the Admin for this business. Joining someone else’s team? Open your invitation link instead."
      }
    >
      {!invitation && (
        <FormField
          name="businessName"
          control={control}
          label="Business name"
          autoCapitalize="words"
          editable={!isSubmitting}
        />
      )}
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
      {errors.root?.message && <Text role="alert">{errors.root.message}</Text>}
      {!online && <Text role="alert">Reconnect to finish signing up.</Text>}
      <Button loading={isSubmitting} disabled={!online} onPress={submit}>
        {invitation ? "Accept invitation" : "Create business"}
      </Button>
      <Button variant="secondary" disabled={isSubmitting} onPress={logout}>
        Use a different account
      </Button>
    </AuthScreen>
  );
}
