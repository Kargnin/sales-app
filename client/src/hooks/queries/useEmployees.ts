import { useQueryClient } from "@tanstack/react-query";
import {
  inviteResponseSchema,
  salesmanSchema,
  successSchema,
  teamSchema,
  teamQuerySchema,
  type CreateEmployeeInput,
} from "@sales-app/shared";
import { useCommand } from "../useCommand";
import { usePrivateKey } from "../usePrivateKey";
import type { z } from "zod";
import { useListQuery } from "./useListQuery";

export function useEmployees(params: z.input<typeof teamQuerySchema>) {
  return useListQuery(
    "employees",
    "/api/users",
    teamQuerySchema,
    teamSchema,
    params,
  );
}

// The invitation link exists only in the creation response. Return it to the
// active screen without storing it in the list or the mutation cache.
export function useTeamActions() {
  const queryKey = usePrivateKey("employees");
  const client = useQueryClient();
  const submit = useCommand(queryKey);

  function refresh<T>(result: T) {
    void client.invalidateQueries({ queryKey });
    return result;
  }

  return {
    create: (body: CreateEmployeeInput) =>
      submit("/api/users", salesmanSchema, { method: "POST", body }).then(
        refresh,
      ),
    invite: (email: string) =>
      submit("/api/users/generate-invite", inviteResponseSchema, {
        method: "POST",
        body: { email },
      }).then(refresh),
    resend: (id: string) =>
      submit(`/api/users/invites/${id}/resend`, inviteResponseSchema, {
        method: "POST",
        body: {},
      }).then(refresh),
    revoke: (id: string) =>
      submit(`/api/users/invites/${id}/revoke`, successSchema, {
        method: "POST",
        body: {},
      }).then(refresh),
  };
}
