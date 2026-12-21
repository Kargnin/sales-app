import { useRef, useState } from "react";
import { useIsFocused } from "expo-router";
import { randomUUID } from "expo-crypto";
import { onlineManager, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createVisitCommandSchema,
  fieldVisitSessionsQuerySchema,
  fieldVisitSessionsSchema,
  fieldVisitSessionSchema,
  hasPermission,
  visitCompletionReceiptSchema,
  visitListSchema,
  visitQuerySchema,
  visitSchema,
  visitSubmissionStatusSchema,
  type CreateVisitCommand,
  type CreateVisitInput,
  type FieldVisit,
  type User,
  type Visit,
  type z,
} from "@sales-app/shared";
import { apiClient, ApiError } from "../../lib/apiClient";
import { trackOutcome } from "../../lib/telemetry";
import { useAuthStore } from "../../stores/authStore";
import { useCommand } from "../useCommand";
import { useOnline } from "../useOnline";
import { usePrivateKey } from "../usePrivateKey";
import { useDiscardDeniedData, useListQuery } from "./useListQuery";

const resource = "field-visits";
const endpoint = "/api/visits/sessions";
const denied = (error: unknown) =>
  error instanceof ApiError && [403, 404].includes(error.status);
const rejected = (error: unknown) =>
  error instanceof ApiError && error.status < 500;

export function finished(
  visit: Pick<FieldVisit, "sessionStatus" | "lateCompletedAt">,
) {
  return visit.sessionStatus === "completed" || visit.lateCompletedAt !== null;
}

function owns(user: User, visit: Pick<Visit, "tenantId" | "salesmanId">) {
  return visit.tenantId === user.tenantId && visit.salesmanId === user.id;
}

export function useFieldSessions(
  params: z.input<typeof fieldVisitSessionsQuerySchema>,
  enabled = true,
) {
  const focused = useIsFocused();
  const online = useOnline();
  const user = useAuthStore((s) => s.user);
  const list = useListQuery(
    resource,
    endpoint,
    fieldVisitSessionsQuerySchema,
    fieldVisitSessionsSchema.refine(({ sessions }) =>
      sessions.every(
        (visit) =>
          user &&
          owns(user, visit) &&
          (!params.shopId || visit.shopId === params.shopId),
      ),
    ),
    params,
    {
      enabled:
        enabled &&
        online &&
        focused &&
        !!user &&
        hasPermission(user.role, "visits:complete"),
      staleTime: 0,
    },
  );
  return { list, online, focused, denied: denied(list.error) };
}

export function useFieldVisitHistory(
  params: z.input<typeof visitQuerySchema>,
  enabled: boolean,
) {
  const focused = useIsFocused();
  const online = useOnline();
  const user = useAuthStore((s) => s.user);
  // History and unfinished work can have identical cursors or page numbers,
  // but they have different response shapes and must never share cache keys.
  const list = useListQuery(
    "field-visit-history",
    "/api/visits",
    visitQuerySchema,
    visitListSchema.refine(({ visits }) =>
      visits.every((visit) => user && owns(user, visit) && !visit.canReview),
    ),
    params,
    {
      enabled:
        enabled &&
        focused &&
        online &&
        !!user &&
        hasPermission(user.role, "visits:complete"),
      staleTime: 0,
    },
  );
  return { list, online, focused, denied: denied(list.error) };
}

// Keep the in-flight lock synchronous. React may not have rendered the
// disabled button yet when a second tap arrives.
function useVisitRequest(user: User) {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const client = useQueryClient();
  function canSend() {
    const state = useAuthStore.getState();
    return (
      state.status === "signedIn" &&
      state.user === user &&
      onlineManager.isOnline()
    );
  }
  async function run(request: () => Promise<void>) {
    if (running.current || !canSend()) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await request();
    } catch (e) {
      setError(e);
    } finally {
      running.current = false;
      setBusy(false);
      if (useAuthStore.getState().user === user) {
        // A lost reply can still change the unfinished count. Refresh reads
        // when visible, never enqueue a write.
        void client.invalidateQueries({
          queryKey: [user.tenantId, user.id, resource],
          refetchType: "none",
        });
      }
    }
  }
  return { busy, error, canSend, run };
}

export function useStartVisit(user: User, shopId: string) {
  const request = useVisitRequest(user);
  const [attempt, setAttempt] = useState<CreateVisitCommand>();
  const [visitId, setVisitId] = useState<string>();
  function start(input: CreateVisitInput) {
    return request.run(async () => {
      // The exact input stays in this form only. A missing receipt may be
      // in flight, so use the original ID even after a successful null read.
      if (attempt) {
        const result = await apiClient(
          "/api/visits/submissions/" + attempt.submissionId,
          visitSubmissionStatusSchema.refine(
            (r) => r.submissionId === attempt.submissionId,
          ),
        );
        if (!request.canSend()) return;
        if (result.visitId) {
          setVisitId(result.visitId);
          return;
        }
      }
      const body =
        attempt ??
        createVisitCommandSchema.parse({
          ...input,
          shopId,
          submissionId: randomUUID(),
        });
      setAttempt(body);
      try {
        const visit = await apiClient(
          "/api/visits",
          visitSchema.refine((v) => owns(user, v) && v.shopId === shopId),
          { method: "POST", body },
        );
        if (useAuthStore.getState().user !== user) return;
        setVisitId(visit.id);
        trackOutcome("visit_submission", "success");
      } catch (error) {
        if (useAuthStore.getState().user !== user) return;
        if (rejected(error)) setAttempt(undefined);
        trackOutcome(
          "visit_submission",
          rejected(error) ? "rejected" : "error",
        );
        throw error;
      }
    });
  }
  return {
    start,
    visitId,
    busy: request.busy,
    denied: denied(request.error),
    error: request.error,
    uncertain: !!attempt && !visitId,
  };
}

export function useFieldVisitDetail(
  user: User,
  id: string,
  request?: ReturnType<typeof useVisitRequest>,
) {
  const key = usePrivateKey(resource);
  const detailKey = [...key, id];
  const online = useOnline();
  const focused = useIsFocused();
  const detail = useQuery<z.output<typeof fieldVisitSessionSchema>>({
    queryKey: detailKey,
    enabled: focused && online,
    gcTime: 0,
    staleTime: 0,
    // Wake up at the server's deadline or check for an earlier Admin close.
    // Only a fresh server read can change the status.
    refetchInterval: ({ state: { data, error } }) =>
      !request?.busy && !error && data?.visit.sessionStatus === "active"
        ? Math.max(
            1000,
            Math.min(
              60_000,
              Date.parse(data.visit.expiresAt) - Date.parse(data.serverTime),
            ),
          )
        : false,
    queryFn: ({ signal }) =>
      apiClient(
        endpoint + "/" + id,
        fieldVisitSessionSchema.refine(
          ({ visit }) => visit.id === id && owns(user, visit),
        ),
        { signal },
      ),
  });
  const unavailable = denied(detail.error) || denied(request?.error);
  useDiscardDeniedData(resource, unavailable);
  return { key, detail, detailKey, online, focused, denied: unavailable };
}

export function useFieldVisit(user: User, id: string) {
  const client = useQueryClient();
  const request = useVisitRequest(user);
  const [uncertain, setUncertain] = useState(false);
  const {
    key,
    detail,
    detailKey,
    online,
    focused,
    denied: unavailable,
  } = useFieldVisitDetail(user, id, request);
  const submit = useCommand(key);

  function finish() {
    return request.run(async () => {
      if (uncertain) {
        const { data } = await detail.refetch({ throwOnError: true });
        if (!request.canSend() || !data || finished(data.visit)) return;
      }
      setUncertain(true);
      try {
        const receipt = await submit(
          "/api/visits/" + id + "/complete",
          visitCompletionReceiptSchema.refine((r) => r.visitId === id),
          { method: "POST", body: {} },
        );
        await client.cancelQueries({ queryKey: detailKey });
        if (useAuthStore.getState().user !== user) return;
        const { visitId, ...completion } = receipt;
        client.setQueryData<z.output<typeof fieldVisitSessionSchema>>(
          detailKey,
          (old) =>
            old && {
              ...old,
              visit: {
                ...old.visit,
                ...completion,
                resolvedAt:
                  completion.reviewStatus === "auto_verified"
                    ? completion.endedAt
                    : null,
              },
            },
        );
        setUncertain(false);
      } catch (error) {
        if (rejected(error)) setUncertain(false);
        if (
          error instanceof ApiError &&
          error.status === 409 &&
          request.canSend()
        )
          void detail.refetch();
        throw error;
      }
    });
  }
  return {
    detail,
    online,
    focused,
    finish,
    uncertain,
    denied: unavailable,
    busy: request.busy,
    error: request.error,
  };
}
