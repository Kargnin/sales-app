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
} from "@sales-app/shared";
import { ApiError } from "../../lib/apiClient";
import { useCommand } from "../useCommand";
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

function productQuery(key: ProductKey, id: string) {
  return {
    queryKey: [...key, id],
    queryFn: async () => {
      if (!entityIdSchema.safeParse(id).success)
        throw new Error("Invalid product link.");
      const user = currentReader(key);
      if (!user) throw new Error("Please sign in.");
      const snapshot = await withSession(() => readProductSnapshot(user, id));
      return snapshot === null ? null : decodeProductSnapshot(snapshot);
    },
  };
}

export function useProduct(id: string) {
  const key = usePrivateKey("products");
  return useQuery({ ...productQuery(key, id), enabled: !!key[1] });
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

export function useSaveProduct(original?: Product) {
  const key = usePrivateKey("products");
  const client = useQueryClient();
  const submit = useCommand(key);

  return useMutation({
    mutationFn: (values: CreateProductInput) =>
      original
        ? submit(`/api/products/${original.id}`, productSchema, {
            method: "PATCH",
            body: updateProductSchema.parse({
              ...values,
              expectedVersion: original.version,
            }),
          })
        : submit("/api/products", productSchema, {
            method: "POST",
            body: values,
          }),
    onSuccess: (product) => {
      client.setQueryData([...key, product.id], product);
      void client.invalidateQueries({ queryKey: key });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409 && original) {
        void client.invalidateQueries({ queryKey: key });
      }
    },
  });
}
