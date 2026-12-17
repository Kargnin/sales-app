import { useAuthStore } from "../stores/authStore";

export function usePrivateKey(resource: string) {
  const user = useAuthStore((state) => state.user);
  return [user?.tenantId, user?.id, resource] as const;
}
