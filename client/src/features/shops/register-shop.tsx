import { useState, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { shopSchema, type Shop } from "@sales-app/shared";
import { Wizard, type WizardConfig } from "../../components/shared";
import { usePrivateKey } from "../../hooks/usePrivateKey";
import { useCommand } from "../../hooks/useCommand";
import { Step1ShopIdentity } from "./Step1ShopIdentity";
import { Step2ShopLocation } from "./Step2ShopLocation";
import { ShopRegisteredSuccess } from "./ShopRegisteredSuccess";
import { shopFormSchema } from "./shop-form";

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

export function RegisterShop({
  resource,
  onViewShop,
  onClose,
}: {
  resource: "shops" | "shop-submissions";
  onViewShop: (id: string) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const key = usePrivateKey(resource);
  const submit = useCommand(key);
  const [createdShop, setCreatedShop] = useState<Shop | null>(null);
  const submitted = useRef(false);

  if (createdShop) {
    return (
      <ShopRegisteredSuccess
        shop={createdShop}
        submission={resource === "shop-submissions"}
        onViewShop={() => onViewShop(createdShop.id)}
      />
    );
  }

  const config: WizardConfig = {
    title: "Register New Shop",
    steps,
    unconfirmedExitWarning:
      resource === "shop-submissions"
        ? "The shop may already be registered. Stay here to retry safely. If you leave, check My Submissions before registering it again."
        : "The shop may already be registered. Stay here to retry safely. If you leave, check Shops before registering it again.",
    onComplete: async (data) => {
      const { addressLine, ...details } = shopFormSchema.parse(data);
      const receipt = shopSchema.refine(
        (shop) =>
          shop.tenantId === key[0] && shop.registeredByUserId === key[1],
      );
      const shop = await submit("/api/shops", receipt, {
        method: "POST",
        body: addressLine ? { ...details, addressLine } : details,
      });
      void queryClient.invalidateQueries({ queryKey: key });
      // A Shop receipt omits rejection reasons. Always read the private
      // submission separately, including after replaying a lost response.
      if (resource === "shops")
        queryClient.setQueryData([...key, shop.id], shop);
      submitted.current = true;
      setCreatedShop(shop);
      return shop.id;
    },
    onClose: () => {
      if (!submitted.current) onClose();
    },
  };

  return <Wizard config={config} />;
}
