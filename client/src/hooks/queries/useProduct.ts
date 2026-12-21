import {
  focusManager,
  onlineManager,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  entityIdSchema,
  hasPermission,
  productSchema,
  updateProductSchema,
  type CreateProductInput,
  type Product,
  type ProductTransitionAction,
} from "@sales-app/shared";
import { apiClient, ApiError } from "../../lib/apiClient";
import { useCommand } from "../useCommand";
import { useOnline } from "../useOnline";
import { readProductSnapshot } from "../../lib/firebaseReads";
import { decodeProductSnapshot } from "../../lib/productSnapshot";
import { withSession, useAuthStore } from "../../stores/authStore";
import { usePrivateKey } from "../usePrivateKey";

type ProductKey = ReturnType<typeof usePrivateKey>;

function currentReader(key: ProductKey) {
  const { status, user } = useAuthStore.getState();
  if (
    status === "signedIn" &&
    user &&
    user.tenantId === key[0] &&
    user.id === key[1] &&
    hasPermission(user.role, "products:read")
  )
    return user;
}

function scopedProduct(key: ProductKey, id?: string) {
  return productSchema.refine(
    (product) => product.tenantId === key[0] && (!id || product.id === id),
  );
}

function isDenied(error: unknown) {
  return error instanceof ApiError && [403, 404].includes(error.status);
}

function detailKey(key: ProductKey, id: string, archived: boolean) {
  return archived ? [...key, id, "archived"] : [...key, id];
}

function productQuery(key: ProductKey, id: string, archived = false) {
  return {
    queryKey: detailKey(key, id, archived),
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      if (!entityIdSchema.safeParse(id).success)
        throw new Error("Invalid product link.");
      const user = currentReader(key);
      if (!user) throw new Error("Please sign in.");
      // Archived records have no published Firebase projection. The Admin
      // endpoint is selected explicitly and never retries a denied SDK read.
      try {
        if (archived) {
          if (!hasPermission(user.role, "products:read-archived")) return null;
          return await apiClient(
            `/api/products/${id}`,
            scopedProduct(key, id),
            { signal },
          );
        }
        const snapshot = await withSession(() => readProductSnapshot(user, id));
        return snapshot === null ? null : decodeProductSnapshot(snapshot);
      } catch (error) {
        if (isDenied(error)) return null;
        throw error;
      }
    },
  };
}

export function useProduct(id: string, archived = false) {
  const key = usePrivateKey("products");
  const online = useOnline();
  return useQuery({
    ...productQuery(key, id, archived),
    enabled: !!key[1] && online,
  });
}

export function usePrefetchProduct() {
  const client = useQueryClient();
  const key = usePrivateKey("products");
  return (product: Product) => {
    const user = currentReader(key);
    if (
      !user ||
      product.tenantId !== user.tenantId ||
      product.archivedAt ||
      !onlineManager.isOnline() ||
      !focusManager.isFocused() ||
      client.isFetching({ queryKey: key })
    )
      return;
    void client.prefetchQuery(productQuery(key, product.id));
  };
}

function useProductCommand(id?: string) {
  const key = usePrivateKey("products");
  const client = useQueryClient();
  const submit = useCommand(key);
  const schema = scopedProduct(key, id);
  function onSettled(saved: Product | undefined, error: Error | null) {
    if (!currentReader(key)) return;
    const conflict = error instanceof ApiError && error.status === 409;
    if (!saved && !conflict && !isDenied(error)) return;

    const current =
      saved ?? (conflict && id && schema.safeParse(error.current).data);
    if (current) {
      // Keep the acknowledged version through a failed refresh, and never
      // store an archived record under the active SDK key.
      const active = detailKey(key, current.id, false);
      void client.cancelQueries({ queryKey: active });
      client.setQueryData(active, current.archivedAt ? null : current);
      const archived = detailKey(key, current.id, true);
      if (current.archivedAt) client.setQueryData(archived, current);
      else client.removeQueries({ queryKey: archived });
    } else if (id && isDenied(error)) {
      client.setQueriesData({ queryKey: [...key, id] }, () => null);
    }
    // Every page, sort order, search and archive filter may have changed.
    void client.invalidateQueries({
      queryKey: key,
      predicate: (query) => typeof query.queryKey[3] === "object",
    });
  }
  return { submit, schema, onSettled };
}

export function useSaveProduct(original?: Product) {
  const { submit, schema, onSettled } = useProductCommand(original?.id);
  return useMutation({
    mutationFn: (values: CreateProductInput) =>
      original
        ? submit(`/api/products/${original.id}`, schema, {
            method: "PATCH",
            body: updateProductSchema.parse({
              ...values,
              expectedVersion: original.version,
            }),
          })
        : submit("/api/products", schema, {
            method: "POST",
            body: values,
          }),
    onSettled,
  });
}

export function useProductTransition(id: string) {
  const { submit, schema, onSettled } = useProductCommand(id);
  return useMutation({
    mutationFn: ({
      action,
      expectedVersion,
    }: {
      action: ProductTransitionAction;
      expectedVersion: number;
    }) =>
      submit(`/api/products/${id}/${action}`, schema, {
        method: "POST",
        body: { expectedVersion },
      }),
    onSettled,
  });
}
