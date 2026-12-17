import { useState } from "react";
import { Stack, useRouter } from "expo-router";
import type { Product } from "@sales-app/shared";
import { ProductAddedSuccess } from "../../../src/features/products/ProductAddedSuccess";
import { ProductForm } from "../../../src/features/products/ProductForm";

export default function NewProductScreen() {
  const router = useRouter();
  const [created, setCreated] = useState<Product | null>(null);
  const close = () => router.dismissTo("/(admin)/products");

  if (created) {
    return (
      <ProductAddedSuccess
        product={created}
        onView={() =>
          router.replace({
            pathname: "/(admin)/products/[id]",
            params: {
              id: created.id,
              ...(created.archivedAt && { archived: "true" }),
            },
          })
        }
        onClose={close}
      />
    );
  }

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: "Add New Product" }} />
      <ProductForm onSaved={setCreated} onCancel={close} />
    </>
  );
}
