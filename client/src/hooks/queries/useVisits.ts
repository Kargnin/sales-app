import { useQuery } from "@tanstack/react-query";
import { visitListSchema, visitQuerySchema } from "@sales-app/shared";
import { apiClient } from "../../lib/apiClient";
import { usePrivateKey } from "../usePrivateKey";

const recent = visitQuerySchema.parse({ limit: 5 });

export function useVisits() {
  const key = usePrivateKey("visits");
  return useQuery({
    queryKey: [...key, recent],
    queryFn: ({ signal }) =>
      apiClient(
        `/api/visits?page=${recent.page}&limit=${recent.limit}`,
        visitListSchema,
        { signal },
      ),
  });
}
