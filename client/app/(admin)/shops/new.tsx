import { useState, useRef } from "react";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { shopSchema, type Shop } from "@sales-app/shared";
import { Wizard, type WizardConfig } from "../../../src/components/shared";
import {
  Step1ShopIdentity,
  Step2ShopLocation,
  ShopRegisteredSuccess,
} from "../../../src/features/shops";
import { shopFormSchema } from "../../../src/features/shops/shop-form";
import { usePrivateKey } from "../../../src/hooks/usePrivateKey";
import { useCommand } from "../../../src/hooks/useCommand";

const steps: WizardConfig["steps"] = [
  {
    key: "shop-identity",
    title: "Shop Identity",
    component: Step1ShopIdentity,
    validationSchema: shopFormSchema
      .pick({ name: true, primaryPhone: true })
      .strip(),
  },
  {
    key: "shop-location",
    title: "Location Details",
    component: ({ isSubmitting }) => (
      <Step2ShopLocation disabled={isSubmitting} />
    ),
    validationSchema: shopFormSchema
      .pick({ addressLine: true, referenceLocation: true })
      .strip(),
  },
];

export default function RegisterNewShopScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const key = usePrivateKey("shops");
  const submit = useCommand(key);
  const [createdShop, setCreatedShop] = useState<Shop | null>(null);
  const submitted = useRef(false);

  if (createdShop) {
    return (
      <ShopRegisteredSuccess
        shopName={createdShop.name}
        onViewShop={() => router.replace(`/(admin)/shops/${createdShop.id}`)}
      />
    );
  }

  const config: WizardConfig = {
    title: "Register New Shop",
    steps,
    onComplete: async (data) => {
      const { addressLine, ...details } = shopFormSchema.parse(data);
      const shop = await submit("/api/shops", shopSchema, {
        method: "POST",
        body: addressLine ? { ...details, addressLine } : details,
      });
      void queryClient.invalidateQueries({ queryKey: key });
      queryClient.setQueryData([...key, shop.id], shop);
      submitted.current = true;
      setCreatedShop(shop);
      return shop.id;
    },
    onClose: () => {
      if (submitted.current) return;
      if (router.canGoBack()) router.back();
      else router.replace("/(admin)/shops");
    },
  };

  return <Wizard config={config} />;
}
