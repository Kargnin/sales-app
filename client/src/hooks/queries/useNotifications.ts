import { useEffect, useSyncExternalStore } from "react";
import { useIsFocused } from "expo-router";
import {
  onlineManager,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  hasPermission,
  notificationCountSchema,
  notificationListSchema,
  notificationQuerySchema,
  notificationReadAllInputSchema,
  notificationReadAllSchema,
  successSchema,
  type NotificationList,
} from "@sales-app/shared";
import { apiClient, ApiError } from "../../lib/apiClient";
import { useAuthStore } from "../../stores/authStore";
import { usePrivateKey } from "../usePrivateKey";
import { useListQuery } from "./useListQuery";
import type { useCursorPages } from "../useCursorPages";

const endpoint = "/api/notifications";
const isOnline = () => onlineManager.isOnline();

export function useNotificationCount() {
  const key = usePrivateKey("notifications");
  const focused = useIsFocused();
  return useQuery({
    queryKey: [...key, "unread-count"],
    enabled: focused && !!key[0] && !!key[1],
    staleTime: 0,
    queryFn: ({ signal }) =>
      apiClient(endpoint + "/unread-count", notificationCountSchema, {
        signal,
      }),
  });
}

type MarkRead = { id: string } | Pick<NotificationList, "readThrough">;

export function useNotifications(pages: ReturnType<typeof useCursorPages>) {
  const key = usePrivateKey("notifications");
  const client = useQueryClient();
  const focused = useIsFocused();
  const online = useSyncExternalStore(
    onlineManager.subscribe,
    isOnline,
    isOnline,
  );
  const list = useListQuery(
    "notifications",
    endpoint,
    notificationQuerySchema,
    notificationListSchema,
    pages.position,
    { enabled: focused, staleTime: 0 },
  );

  const mark = useMutation({
    mutationFn: async (intent: MarkRead) => {
      // Each transaction handles a bounded batch. Never widen the cutoff on
      // continuation or retry, and check the original account before each one.
      for (;;) {
        const { user } = useAuthStore.getState();
        if (
          !user ||
          user.tenantId !== key[0] ||
          user.id !== key[1] ||
          !hasPermission(user.role, "notifications:mark-read")
        )
          throw new Error("Access changed.");
        if (!isOnline()) throw new Error("Check your connection.");
        if ("id" in intent) {
          await apiClient(`${endpoint}/${intent.id}/read`, successSchema, {
            method: "PATCH",
          });
          return;
        }
        const result = await apiClient(
          endpoint + "/mark-all-read",
          notificationReadAllSchema,
          {
            method: "PATCH",
            body: notificationReadAllInputSchema.parse(intent),
          },
        );
        if (!result.hasMore) return;
      }
    },
    onSuccess: (_, intent) => {
      if ("readThrough" in intent && pages.cursor) pages.reset();
    },
    // Even a lost response may have committed one or more batches.
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });

  const denied = [list.error, mark.error].some(
    (error) => error instanceof ApiError && error.status === 403,
  );
  useEffect(() => {
    if (denied) client.removeQueries({ queryKey: key });
  }, [client, denied, key]);

  // An older page can be fetched after newer, unseen events have arrived.
  const first = pages.cursor
    ? client.getQueryData<NotificationList>([...key, { page: 1 }])
    : list.data;
  return { list, mark, denied, online, readThrough: first?.readThrough };
}
