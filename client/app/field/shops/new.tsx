import { router } from "expo-router";
import { hasPermission } from "@sales-app/shared";
import {
  AccessDenied,
  RouteGuard,
} from "../../../src/components/layout/route-guard";
import { RegisterShop } from "../../../src/features/shops/register-shop";

export default function RegisterFieldShopScreen() {
  return (
    <RouteGuard permission="salesman:access">
      {({ role }) =>
        hasPermission(role, "shops:register") ? (
          <RegisterShop
            resource="shop-submissions"
            onViewShop={(shopId) =>
              router.replace({
                pathname: "/field/shops/[shopId]",
                params: { shopId, source: "submissions" },
              })
            }
            onClose={() => {
              if (router.canGoBack()) router.back();
              else router.replace("/(salesman)/field");
            }}
          />
        ) : (
          <AccessDenied />
        )
      }
    </RouteGuard>
  );
}
