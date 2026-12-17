import { useState } from "react";
import { View, ScrollView, Share, Linking } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import {
  entityIdSchema,
  hasPermission,
  isAvailableShop,
  type Shop,
} from "@sales-app/shared";
import { useAdminLayout } from "../../../src/components/layout/use-admin-layout";
import { Text } from "../../../src/components/ui/text";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { LoadError } from "../../../src/components/shared/LoadError";
import { useShop, type ShopAction } from "../../../src/hooks/queries/useShops";
import { getShopMaps } from "../../../src/features/shops";
import { openNewOrder } from "../../../src/features/orders/new-order-button";
import { EditShopForm } from "../../../src/features/shops/edit-shop-form";
import { ApprovalStatus } from "../../../src/features/shops/review-details";
import { ShopConfirmation } from "../../../src/features/shops/shop-confirmation";
import { LocationEvidence } from "../../../src/features/shops/location-evidence";
import { useAuthStore } from "../../../src/stores/authStore";

function Unavailable() {
  return (
    <View className="flex-1 bg-canvas p-4">
      <Text role="alert">This shop is unavailable.</Text>
    </View>
  );
}

export default function ShopDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!entityIdSchema.safeParse(id).success) return <Unavailable />;
  return <Details key={id} id={id} />;
}

function Details({ id }: { id: string }) {
  const { shopMaps, mapsError } = getShopMaps();
  const wide = useAdminLayout().contentWidth >= 768;
  const { detail, change, denied, conflict, focused, online } = useShop(id);
  const { data: shop, isPending, error, refetch } = detail;
  const role = useAuthStore((state) => state.user?.role);
  // Keep the version and location revision the Admin actually reviewed.
  const [editing, setEditing] = useState<Shop | null>(null);
  const [confirmation, setConfirmation] = useState<{
    action: ShopAction;
    shop: Shop;
  } | null>(null);
  const [actionError, setActionError] = useState("");

  if (denied) return <Unavailable />;
  if (editing)
    return (
      <EditShopForm
        shop={editing}
        changed={conflict || shop?.version !== editing.version}
        onSubmit={(body) => change.mutateAsync({ action: "edit", body })}
        onClose={() => {
          setEditing(null);
          change.reset();
        }}
      />
    );
  if (online && isPending) {
    return (
      <View
        className="flex-1 bg-canvas gap-4 px-4 pt-4"
        accessible
        accessibilityLabel="Loading shop"
      >
        <View className="bg-stone-border rounded w-[60%] h-7" />
        <View className="bg-stone-border rounded w-full h-28" />
        <View className="bg-stone-border rounded w-full h-44" />
      </View>
    );
  }

  const openLink = async (url: string) => {
    setActionError("");
    try {
      await Linking.openURL(url);
    } catch {
      setActionError("Unable to open this link on your device.");
    }
  };

  const changed = confirmation && confirmation.shop.version !== shop?.version;
  const disabled = !online || !!error || detail.isFetching || change.isPending;
  const begin = (action: ShopAction) => {
    if (!shop || disabled) return;
    change.reset();
    setConfirmation({ action, shop });
  };
  const location = shop?.referenceLocation;
  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerStyle={{ paddingBottom: 16 }}
      contentInsetAdjustmentBehavior="automatic"
    >
      <Stack.Screen options={{ title: "Shop Details" }} />
      <View className="p-4 gap-4 max-w-4xl self-center w-full">
        {!online ? (
          <Text role="alert">
            {shop
              ? "You’re offline. Showing saved shop details. Reconnect to make changes."
              : "Reconnect to load this shop."}
          </Text>
        ) : error ? (
          <LoadError
            message={
              shop
                ? `Showing saved shop details. ${error.message}`
                : error.message
            }
            onRetry={refetch}
            retrying={detail.isFetching}
          />
        ) : detail.isFetching ? (
          <Text role="status">Checking the latest shop details…</Text>
        ) : null}
        {(conflict || (changed && !change.isPending)) && (
          <Text role="alert">
            This shop has changed. Check the latest details before continuing.
          </Text>
        )}
        {shop && location && role && (
          <>
            <View className="gap-2">
              <ApprovalStatus shop={shop} />
              <Text variant="display" role="heading" color="midnight">
                {shop.name}
              </Text>
              {shop.archivedAt ? (
                <Text>Archived shops can’t receive new visits or orders.</Text>
              ) : shop.approvalStatus === "rejected" ? (
                <Text>
                  The registering salesman can correct and resubmit this shop.
                </Text>
              ) : shop.approvalStatus === "pending_approval" ? (
                <Text>Approval is required for visits and orders.</Text>
              ) : null}
            </View>
            <View className={wide ? "flex-row gap-4" : "gap-4"}>
              <View className={wide ? "flex-1 gap-4" : "gap-4"}>
                {isAvailableShop(shop) &&
                  hasPermission(role, "orders:submit") && (
                    <Button
                      disabled={disabled}
                      onPress={() => openNewOrder(shop.id)}
                    >
                      New Order
                    </Button>
                  )}
                <Card className="gap-3">
                  <Text role="heading" variant="heading-sm" color="charcoal">
                    Business information
                  </Text>
                  <Text>{shop.primaryPhone}</Text>
                  <Text>{shop.addressLine ?? "No address provided"}</Text>
                  <View className="flex-row flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      className="px-4"
                      onPress={() => openLink(`tel:${shop.primaryPhone}`)}
                    >
                      Call shop
                    </Button>
                    <Button
                      variant="secondary"
                      className="px-4"
                      onPress={() =>
                        openLink(`https://wa.me/${shop.primaryPhone.slice(1)}`)
                      }
                    >
                      WhatsApp
                    </Button>
                    {process.env.EXPO_OS !== "web" && (
                      <Button
                        variant="secondary"
                        className="px-4"
                        onPress={() =>
                          Share.share({
                            message: [
                              shop.name,
                              shop.primaryPhone,
                              shop.addressLine,
                            ]
                              .filter(Boolean)
                              .join("\n"),
                          }).catch(() =>
                            setActionError("Unable to share shop details."),
                          )
                        }
                      >
                        Share
                      </Button>
                    )}
                  </View>
                  {actionError && <Text role="alert">{actionError}</Text>}
                </Card>
                <Button
                  variant="secondary"
                  onPress={() => router.push(`/shop-approvals/${shop.id}`)}
                >
                  {shop.approvalStatus === "pending_approval" &&
                  !shop.archivedAt
                    ? "Review shop"
                    : "Approval history"}
                </Button>
                {!shop.archivedAt && hasPermission(role, "shops:edit") && (
                  <Button
                    variant="secondary"
                    disabled={disabled}
                    onPress={() => {
                      change.reset();
                      setEditing(shop);
                    }}
                  >
                    Edit shop
                  </Button>
                )}
              </View>
              <View className={wide ? "flex-1 gap-3" : "gap-3"}>
                <LocationEvidence key={location.id} location={location}>
                  {mapsError && <Text role="alert">{mapsError}</Text>}
                  {focused && shopMaps && (
                    <View className="h-44 rounded-10 overflow-hidden border border-stone-border">
                      <shopMaps.ShopMapCanvas
                        shops={[shop]}
                        selectedShopId={shop.id}
                      />
                    </View>
                  )}
                </LocationEvidence>
                {!shop.archivedAt &&
                  location.confirmationStatus === "pending" &&
                  hasPermission(role, "shops:confirm-location") && (
                    <Button
                      disabled={disabled}
                      onPress={() => begin("confirm-location")}
                    >
                      Confirm location
                    </Button>
                  )}
              </View>
            </View>
            {hasPermission(
              role,
              shop.archivedAt ? "shops:restore" : "shops:archive",
            ) && (
              <Button
                variant={shop.archivedAt ? "primary" : "secondary"}
                disabled={disabled}
                onPress={() => begin(shop.archivedAt ? "restore" : "archive")}
              >
                {shop.archivedAt ? "Restore shop" : "Archive shop"}
              </Button>
            )}
            {confirmation && !conflict && !changed && (
              <ShopConfirmation
                action={confirmation.action}
                shop={confirmation.shop}
                pending={change.isPending}
                disabled={disabled}
                error={
                  !online
                    ? "Reconnect before continuing."
                    : error
                      ? "Close and refresh before continuing."
                      : change.error?.message
                }
                onCancel={() => setConfirmation(null)}
                onConfirm={() =>
                  change.mutate(confirmation, {
                    onSuccess: () => setConfirmation(null),
                  })
                }
              />
            )}
          </>
        )}
      </View>
    </ScrollView>
  );
}
