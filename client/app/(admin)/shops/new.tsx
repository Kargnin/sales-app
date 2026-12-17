import { useRouter } from "expo-router";
import { RegisterShop } from "../../../src/features/shops/register-shop";

export default function RegisterNewShopScreen() {
  const router = useRouter();
  return (
    <RegisterShop
      resource="shops"
      onViewShop={(id) => router.replace(`/(admin)/shops/${id}`)}
      onClose={() => {
        if (router.canGoBack()) router.back();
        else router.replace("/(admin)/shops");
      }}
    />
  );
}
