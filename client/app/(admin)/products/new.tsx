import { useState } from "react";
import { Stack, useRouter } from "expo-router";
import type { Product } from "@sales-app/shared";
import { ProductAddedSuccess } from "../../../src/features/products/ProductAddedSuccess";
import { ProductForm } from "../../../src/features/products/ProductForm";

export default function NewProductScreen() {
  const router = useRouter();
  const [created, setCreated] = useState<Product | null>(null);

  if (created) {
    return (
      <ProductAddedSuccess
        productName={created.name}
        productId={created.id}
        onAnimationComplete={() => {
          router.dismissTo("/(admin)/products");
          router.push(`/(admin)/products/${created.id}`);
        }}
      />
    );
  }

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: "Add New Product" }} />
      <ProductForm
        onSaved={setCreated}
        onCancel={() => router.dismissTo("/(admin)/products")}
      />
    </>
  );
}
