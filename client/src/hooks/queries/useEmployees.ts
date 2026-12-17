import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import {
  entityIdSchema,
  inviteResponseSchema,
  salesmanSchema,
  successSchema,
  teamSchema,
  teamQuerySchema,
  type CreateEmployeeInput,
  type UpdateEmployeeInput,
} from "@sales-app/shared";
import { apiClient, ApiError } from "../../lib/apiClient";
import { useCommand } from "../useCommand";
import { useOnline } from "../useOnline";
import { usePrivateKey } from "../usePrivateKey";
import type { z } from "zod";
import { useListQuery } from "./useListQuery";

export function useEmployees(params: z.input<typeof teamQuerySchema>) {
  const focused = useIsFocused();
  const online = useOnline();
  const [tenantId, owner] = usePrivateKey("employees");
  return useListQuery(
    "employees",
    "/api/users",
    teamQuerySchema,
    teamSchema.refine(
      ({ admin, salesmen }) =>
        admin.id === owner &&
        admin.tenantId === tenantId &&
        salesmen.every(
          (user) => user.tenantId === tenantId && user.id !== owner,
        ),
    ),
    params,
    { enabled: focused && online, staleTime: 0 },
  );
}

// Changing access changes counts, seats and potentially every page. Discard
// inactive pages so an offboarded identity can't resurface on back navigation.
function useRefreshTeam() {
  const queryKey = usePrivateKey("employees");
  const client = useQueryClient();
  return () => {
    client.removeQueries({ queryKey, type: "inactive" });
    void client.invalidateQueries({ queryKey });
  };
}

export function useSalesman(id: string) {
  const key = usePrivateKey("salesman");
  const queryKey = [...key, id];
  const focused = useIsFocused();
  const online = useOnline();
  const client = useQueryClient();
  const refresh = useRefreshTeam();
  const submit = useCommand(key);
  const endpoint = `/api/users/${id}`;
  const schema = salesmanSchema.refine(
    (user) => user.id === id && user.tenantId === key[0] && user.id !== key[1],
  );
  const profile = useQuery({
    queryKey,
    enabled: focused && online && !!key[1],
    staleTime: 0,
    queryFn: async ({ signal }) => {
      if (!entityIdSchema.safeParse(id).success || id === key[1]) return null;
      try {
        return await apiClient(endpoint, schema, { signal });
      } catch (error) {
        if (error instanceof ApiError && [403, 404].includes(error.status)) {
          refresh();
          return null;
        }
        throw error;
      }
    },
  });
  const change = useMutation({
    gcTime: 0,
    mutationFn: async (
      edit: Omit<UpdateEmployeeInput, "submissionId"> | "offboard",
    ) => {
      if (edit === "offboard") {
        await submit(endpoint + "/offboard", successSchema, {
          method: "POST",
          body: { confirm: true },
        });
        return null;
      }
      return submit(endpoint, schema, { method: "PATCH", body: edit });
    },
    onSettled(result, error) {
      const removed =
        error instanceof ApiError && [403, 404].includes(error.status);
      if (result !== undefined || removed) {
        void client.cancelQueries({ queryKey });
        client.setQueryData(queryKey, result ?? null);
        refresh();
      } else if (error instanceof ApiError && error.status === 409) {
        refresh();
      }
    },
  });
  return { profile, change };
}

// Return private invitation links only to the active screen. Never put a
// creation response in the list, the navigation state, or a mutation cache.
export function useTeamActions() {
  const key = usePrivateKey("employees");
  const refresh = useRefreshTeam();
  const submit = useCommand(key);

  async function send<S extends z.ZodTypeAny>(
    path: string,
    schema: S,
    body: object,
  ) {
    try {
      const result = await submit("/api/users" + path, schema, {
        method: "POST",
        body,
      });
      refresh();
      return result;
    } catch (error) {
      if (error instanceof ApiError && [404, 409, 410].includes(error.status))
        refresh();
      throw error;
    }
  }

  return {
    create: (body: CreateEmployeeInput) =>
      send(
        "",
        salesmanSchema.refine(
          (member) => member.tenantId === key[0] && member.id !== key[1],
        ),
        body,
      ),
    invite: (email: string) =>
      send("/generate-invite", inviteResponseSchema, { email }),
    resend: (id: string) =>
      send(`/invites/${id}/resend`, inviteResponseSchema, {}),
    revoke: (id: string) => send(`/invites/${id}/revoke`, successSchema, {}),
  };
}
