import { useOnline } from "../useOnline";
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
import { destinationFor } from "../../features/notifications/destination";
import { useAuthStore } from "../../stores/authStore";
import { usePrivateKey } from "../usePrivateKey";
import { useDiscardDeniedData, useListQuery } from "./useListQuery";
import type { useCursorPages } from "../useCursorPages";

const endpoint = "/api/notifications";
const isOnline = () => onlineManager.isOnline();
const isForbidden = (error: unknown) =>
  error instanceof ApiError && error.status === 403;

export function useNotificationCount() {
  const key = usePrivateKey("notifications");
  const focused = useIsFocused();
  const online = useOnline();
  const count = useQuery({
    queryKey: [...key, "unread-count"],
    enabled: focused && online && !!key[0] && !!key[1],
    staleTime: 0,
    queryFn: ({ signal }) =>
      apiClient(endpoint + "/unread-count", notificationCountSchema, {
        signal,
      }),
  });
  useDiscardDeniedData("notifications", isForbidden(count.error));
  return count;
}

type MarkRead = { id: string } | Pick<NotificationList, "readThrough">;

export function useNotifications(pages: ReturnType<typeof useCursorPages>) {
  const key = usePrivateKey("notifications");
  const role = useAuthStore((state) => state.user?.role);
  const client = useQueryClient();
  const focused = useIsFocused();
  const online = useOnline();
  const list = useListQuery(
    "notifications",
    endpoint,
    notificationQuerySchema,
    // Reject the whole response before caching even the text of a notice
    // that belongs to the other role.
    notificationListSchema.refine(({ notifications }) =>
      notifications.every(
        (item) => role && destinationFor(role, item) !== null,
      ),
    ),
    pages.position,
    { enabled: focused && online, staleTime: 0 },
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
    onSettled: (_, error) => {
      if (!isForbidden(error))
        return client.invalidateQueries({ queryKey: key });
    },
  });

  useDiscardDeniedData("notifications", isForbidden(mark.error));
  const denied = isForbidden(list.error) || isForbidden(mark.error);

  // An older page can be fetched after newer, unseen events have arrived.
  const first = pages.cursor
    ? client.getQueryData<NotificationList>([...key, { page: 1 }])
    : list.data;
  return { list, mark, denied, online, readThrough: first?.readThrough };
}
