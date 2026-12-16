import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  inviteResponseSchema,
  salesmanSchema,
  successSchema,
  teamSchema,
  type CreateEmployeeInput,
} from "@sales-app/shared";
import { apiClient } from "../../lib/apiClient";
import { usePrivateKey } from "../usePrivateKey";

export function useEmployees(page: number) {
  const key = usePrivateKey("employees");
  return useQuery({
    queryKey: [...key, page],
    queryFn: ({ signal }) =>
      apiClient(`/api/users?page=${page}`, teamSchema, { signal }),
  });
}

// The invitation link exists only in the creation response. Return it to the
// active screen without storing it in the list or the mutation cache.
export function useTeamActions() {
  const queryKey = usePrivateKey("employees");
  const client = useQueryClient();

  function refresh<T>(result: T) {
    void client.invalidateQueries({ queryKey });
    return result;
  }

  return {
    create: (body: CreateEmployeeInput) =>
      apiClient("/api/users", salesmanSchema, { method: "POST", body }).then(
        refresh,
      ),
    invite: (email: string) =>
      apiClient("/api/users/generate-invite", inviteResponseSchema, {
        method: "POST",
        body: { email },
      }).then(refresh),
    resend: (id: string) =>
      apiClient(`/api/users/invites/${id}/resend`, inviteResponseSchema, {
        method: "POST",
        body: {},
      }).then(refresh),
    revoke: (id: string) =>
      apiClient(`/api/users/invites/${id}/revoke`, successSchema, {
        method: "POST",
        body: {},
      }).then(refresh),
  };
}
