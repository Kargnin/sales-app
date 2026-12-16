import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  entityIdSchema,
  productSchema,
  updateProductSchema,
  type CreateProductInput,
  type Product,
} from "@sales-app/shared";
import { apiClient, ApiError } from "../../lib/apiClient";
import { readProductSnapshot } from "../../lib/firebaseReads";
import { decodeProductSnapshot } from "../../lib/productSnapshot";
import { withSession, useAuthStore } from "../../stores/authStore";
import { usePrivateKey } from "../usePrivateKey";

export function useProduct(id: string) {
  const key = usePrivateKey("products");
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: [...key, id],
    queryFn: async () => {
      if (!entityIdSchema.safeParse(id).success)
        throw new Error("Invalid product link.");
      if (!user) throw new Error("Please sign in.");
      const snapshot = await withSession(() => readProductSnapshot(user, id));
      return decodeProductSnapshot(snapshot);
    },
  });
}

export function useSaveProduct(original?: Product) {
  const key = usePrivateKey("products");
  const client = useQueryClient();

  return useMutation({
    mutationFn: (values: CreateProductInput) =>
      original
        ? apiClient(`/api/products/${original.id}`, productSchema, {
            method: "PATCH",
            body: updateProductSchema.parse({
              ...values,
              expectedVersion: original.version,
            }),
          })
        : apiClient("/api/products", productSchema, {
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
