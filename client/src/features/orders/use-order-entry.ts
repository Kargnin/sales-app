import { useRef, useState } from "react";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import {
  createOrderSchema,
  entityIdSchema,
  MAX_ORDER_LINES,
  orderDraftSchema,
  orderPreviewSchema,
  orderReceiptSchema,
  orderSubmissionStatusSchema,
  productSchema,
  z,
  type OrderDraft,
  type OrderPreview,
  type Product,
  type User,
} from "@sales-app/shared";
import { ApiError, apiClient } from "../../lib/apiClient";
import {
  finished,
  type useFieldVisitDetail,
} from "../../hooks/queries/useFieldVisits";
import { trackOutcome } from "../../lib/telemetry";
import { useAuthStore } from "../../stores/authStore";
import {
  clearOrderDraft,
  updateOrderDraft,
  useOrderDraft,
} from "../../stores/orderDraft";

type Quote = {
  order: OrderPreview;
  selection: OrderDraft["items"];
  changed: boolean;
};
type Failure = { message: string; unavailable?: string };

export function useOrderEntry(
  user: User,
  onAccepted: (id: string) => void,
  session?: ReturnType<typeof useFieldVisitDetail>,
) {
  const items = useOrderDraft((s) => s.items);
  const submissionId = useOrderDraft((s) => s.submissionId);
  const [checked, setChecked] = useState<string | null>(null);
  const [quote, setQuote] = useState<Quote>();
  const [error, setError] = useState<Failure>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const client = useQueryClient();
  // Only remember the catalog version seen on this screen. No price or
  // version survives a restart, so restored quantities always need review.
  const seen = useRef(new Map<string, number>());

  function fail(e: unknown) {
    const unavailable =
      e instanceof ApiError && e.status === 400
        ? z.object({ productId: entityIdSchema }).safeParse(e.current).data
            ?.productId
        : undefined;
    if (unavailable) setQuote(undefined);
    setError({
      message: e instanceof Error ? e.message : "Please try again.",
      unavailable,
    });
  }

  function change(productId: string, quantity: number, product?: Product) {
    if (running.current) return;
    const next = [...items];
    const index = next.findIndex((line) => line.productId === productId);
    if (quantity && index < 0 && next.length === MAX_ORDER_LINES) {
      setError({ message: `Select up to ${MAX_ORDER_LINES} products.` });
      return;
    }
    if (quantity)
      next[index < 0 ? next.length : index] = { productId, quantity };
    else if (index >= 0) next.splice(index, 1);
    try {
      updateOrderDraft(user, { items: next });
      if (!quantity) seen.current.delete(productId);
      else if (product) seen.current.set(productId, product.version);
      setError(undefined);
    } catch (e) {
      fail(e);
    }
  }

  function discard() {
    try {
      clearOrderDraft(user);
      setError(undefined);
      setQuote(undefined);
      seen.current.clear();
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  }

  async function run(work: () => Promise<void>) {
    if (running.current || useAuthStore.getState().user !== user) return;
    if (!onlineManager.isOnline()) {
      setError({ message: "Reconnect to continue." });
      return;
    }
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (e) {
      fail(e);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  // Leaving this screen doesn't cancel a transaction. Its eventual response
  // must never consume another draft or the marker for a newer submission.
  function ownsSubmission(id: string) {
    return (
      useAuthStore.getState().user === user &&
      useOrderDraft.getState().submissionId === id
    );
  }

  function accepted(id: string, expectedSubmission: string) {
    if (!ownsSubmission(expectedSubmission)) return;
    clearOrderDraft(user);
    setQuote(undefined);
    // Detail refresh can fail after a confirmed write. Keep only the
    // acknowledgement in the private read cache, never the receipt's URL.
    if (user.role === "salesman")
      client.setQueryData(
        [user.tenantId, user.id, "order-acknowledgement", id],
        true,
      );
    // A recovered submission may have completed a Visit even when the
    // original screen and its Visit ID are gone.
    for (const resource of [
      "orders",
      "dashboard",
      "notifications",
      "field-visits",
    ]) {
      void client.invalidateQueries({
        queryKey: [user.tenantId, user.id, resource],
      });
    }
    onAccepted(id);
  }

  function check() {
    if (!submissionId) return;
    return run(async () => {
      const { orderId } = await apiClient(
        `/api/orders/submissions/${submissionId}`,
        orderSubmissionStatusSchema.refine(
          (result) => result.submissionId === submissionId,
        ),
      );
      if (orderId) accepted(orderId, submissionId);
      // Absence of a receipt doesn't exclude an in-flight commit. Retain the
      // same submission ID through the next explicit review and retry.
      else if (ownsSubmission(submissionId)) {
        setChecked(submissionId);
        setQuote(undefined);
      }
    });
  }

  async function price(draft: OrderDraft) {
    if (session) {
      const { data } = await session.detail.refetch({ throwOnError: true });
      if (!data || finished(data.visit) || data.visit.shopId !== draft.shopId)
        throw new Error("This visit is no longer available for orders.");
      if (useAuthStore.getState().user !== user || !onlineManager.isOnline())
        return;
    }
    const order = await apiClient(
      "/api/orders/preview",
      orderPreviewSchema.refine(
        (result) =>
          result.shopId === draft.shopId &&
          result.intakeMethod === draft.intakeMethod &&
          result.items.length === draft.items.length &&
          result.items.every(
            ({ productId, quantity }, i) =>
              productId === draft.items[i].productId &&
              quantity === draft.items[i].quantity,
          ),
      ),
      { method: "POST", body: orderDraftSchema.parse(draft) },
    );
    const changed = order.items.some(
      (line) =>
        seen.current.has(line.productId) &&
        seen.current.get(line.productId) !== line.expectedProductVersion,
    );
    for (const line of order.items)
      seen.current.set(line.productId, line.expectedProductVersion);
    setQuote({ order, selection: draft.items, changed });
  }

  function submit() {
    if (
      !quote ||
      quote.selection !== items ||
      (submissionId && checked !== submissionId)
    )
      return;
    return run(async () => {
      const { shopId, intakeMethod } = quote.order;
      const visit = session?.detail.data?.visit;
      if (
        session &&
        (!visit ||
          finished(visit) ||
          visit.shopId !== shopId ||
          session.detail.error)
      )
        throw new Error("Check this visit before placing an order.");
      const id = submissionId ?? randomUUID();
      const body = createOrderSchema.parse({
        submissionId: id,
        shopId,
        intakeMethod,
        ...(visit && { visitId: visit.id }),
        items: quote.order.items.map(
          ({ productId, quantity, expectedProductVersion }) => ({
            productId,
            quantity,
            expectedProductVersion,
          }),
        ),
      });

      // Make recovery possible before the request leaves the device.
      if (!submissionId) updateOrderDraft(user, { submissionId: id });
      setChecked(id);
      try {
        const receipt = await apiClient(
          "/api/orders",
          orderReceiptSchema.refine(
            (result) =>
              result.submissionId === id &&
              result.createdByUserId === user.id &&
              result.shopId === shopId &&
              result.intakeMethod === intakeMethod &&
              result.visitId === (visit?.id ?? null),
          ),
          { method: "POST", body },
        );
        trackOutcome("order_submission", "success");
        accepted(receipt.id, id);
      } catch (e) {
        if (!ownsSubmission(id)) return;
        trackOutcome(
          "order_submission",
          e instanceof ApiError && e.status < 500 ? "rejected" : "error",
        );
        setChecked(null);
        if (!(e instanceof ApiError) || e.status >= 500) throw e;
        // A prior attempt can commit between a status check and this POST.
        if (submissionId && e.status === 409 && !e.current) throw e;
        updateOrderDraft(user, { submissionId: null });
        setQuote(undefined);
        if (e.status === 409 && productSchema.safeParse(e.current).success) {
          void client.invalidateQueries({
            queryKey: [user.tenantId, user.id, "products"],
          });
          await price({ shopId, intakeMethod, items });
          return;
        }
        if (session && [403, 404, 409].includes(e.status))
          void session.detail.refetch();
        throw e;
      }
    });
  }

  return {
    items,
    error,
    busy,
    quote,
    change,
    check,
    submit,
    discard,
    needsCheck: !!submissionId && checked !== submissionId,
    review: (draft: OrderDraft) => run(() => price(draft)),
    edit: () => {
      setQuote(undefined);
      setError(undefined);
    },
  };
}
