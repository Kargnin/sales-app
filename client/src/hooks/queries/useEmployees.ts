import { useQuery } from "@tanstack/react-query";
import { teamSchema } from "@sales-app/shared";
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
