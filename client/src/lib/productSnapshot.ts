import { productSchema, type Product } from "@sales-app/shared";
import { useAuthStore } from "../stores/authStore";

// Accept only the published Firestore projection, never a private catalog record.
export interface ProductSnapshot {
  readonly id: string;
  data(): unknown;
}

export function decodeProductSnapshot(snapshot: ProductSnapshot): Product {
  const { status, user } = useAuthStore.getState();
  if (status !== "signedIn" || !user) throw new Error("Please sign in.");

  const result = productSchema.safeParse(snapshot.data());
  if (
    !result.success ||
    result.data.id !== snapshot.id ||
    result.data.archivedAt !== null ||
    result.data.tenantId !== user.tenantId
  ) {
    throw new Error("Invalid product snapshot.");
  }
  return result.data;
}
