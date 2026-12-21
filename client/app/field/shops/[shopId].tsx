import { useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  canEditShop,
  entityIdSchema,
  hasPermission,
  isAvailableShop,
  type ShopSubmission,
  type User,
} from "@sales-app/shared";
import {
  AccessDenied,
  RouteGuard,
} from "../../../src/components/layout/route-guard";
import { PageHeader } from "../../../src/components/layout/page-header";
import { LoadError } from "../../../src/components/shared/LoadError";
import { Card } from "../../../src/components/ui/card";
import { Button } from "../../../src/components/ui/button";
import { Text } from "../../../src/components/ui/text";
import { getShopMaps } from "../../../src/features/shops/maps";
import { ApprovalStatus } from "../../../src/features/shops/review-details";
import { ShopContactActions } from "../../../src/features/shops/ShopContactActions";
import { EditShopForm } from "../../../src/features/shops/edit-shop-form";
import { useFieldShop } from "../../../src/hooks/queries/useFieldShop";

function Unavailable() {
  return (
    <View className="flex-1 bg-canvas">
      <PageHeader title="Shop details" />
      <Text className="p-4 self-center" role="alert">
        This shop is unavailable.
      </Text>
    </View>
  );
}

export default function FieldShopScreen() {
  const { shopId, source } = useLocalSearchParams<{
    shopId: string;
    source?: string;
  }>();
  const submission = source === "submissions";
  return (
    <RouteGuard permission="salesman:access">
      {(user) => {
        if (
          !entityIdSchema.safeParse(shopId).success ||
          (source !== undefined && !submission)
        )
          return <Unavailable />;
        if (
          !hasPermission(
            user.role,
            submission ? "shops:read-submissions" : "shops:read",
          )
        )
          return <AccessDenied />;
        return (
          <Details
            key={shopId + source}
            id={shopId}
            submission={submission}
            user={user}
          />
        );
      }}
    </RouteGuard>
  );
}

function Details({
  id,
  submission,
  user,
}: {
  id: string;
  submission: boolean;
  user: User;
}) {
  const insets = useSafeAreaInsets();
  const { detail, change, conflict, denied, focused, online } = useFieldShop(
    id,
    submission,
  );
  const [editing, setEditing] = useState<ShopSubmission | null>(null);
  const { data: shop, isFetching, error, refetch } = detail;
  if (denied) return <Unavailable />;
  if (editing)
    return (
      <EditShopForm
        shop={editing}
        correctionReason={editing.rejectionReason}
        changed={conflict || shop?.version !== editing.version}
        onSubmit={(body) => change.mutateAsync({ action: "edit", body })}
        onClose={() => {
          setEditing(null);
          change.reset();
        }}
      />
    );
  const current = focused && online && !error && !isFetching;
  const actor = { sub: user.id, tenantId: user.tenantId, role: user.role };
  const { shopMaps, mapsError } = getShopMaps();
  const location = shop?.referenceLocation;

  return (
    <View className="flex-1 bg-canvas">
      <PageHeader
        title="Shop details"
        refreshing={isFetching}
        onRefresh={online ? refetch : undefined}
      />
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
        contentInsetAdjustmentBehavior="automatic"
      >
        <View className="w-full max-w-2xl self-center gap-4 p-4">
          {!online ? (
            <Text role="alert">
              {shop
                ? "You’re offline. Showing saved shop details."
                : "You’re offline. Reconnect to check shop details."}
            </Text>
          ) : error ? (
            <LoadError
              message={
                shop
                  ? "Couldn’t refresh. Showing saved shop details."
                  : "Couldn’t load this shop. Check your connection and retry."
              }
              onRetry={refetch}
              retrying={isFetching}
            />
          ) : !shop ? (
            <View
              accessible
              accessibilityLabel="Loading shop"
              className="gap-4"
            >
              <View className="h-8 w-2/3 rounded bg-stone-border" />
              <View className="h-28 rounded-10 bg-stone-border" />
            </View>
          ) : isFetching ? (
            <Text role="status">Checking the latest shop details…</Text>
          ) : null}
          {shop && location && (
            <>
              <View className="gap-2">
                <ApprovalStatus shop={shop} />
                <Text role="heading" color="midnight" variant="display">
                  {shop.name}
                </Text>
                {current &&
                  Platform.OS !== "web" &&
                  isAvailableShop(shop) &&
                  hasPermission(user.role, "visits:start") && (
                    <Button
                      onPress={() =>
                        router.push({
                          pathname: "/field/visits/start",
                          params: { shopId: shop.id },
                        })
                      }
                    >
                      Start visit
                    </Button>
                  )}
                {current &&
                  isAvailableShop(shop) &&
                  hasPermission(user.role, "orders:submit") && (
                    <Button
                      variant="secondary"
                      onPress={() =>
                        router.push({
                          pathname: "/field/orders/new",
                          params: { shopId: shop.id },
                        })
                      }
                    >
                      Phone order
                    </Button>
                  )}
                {shop.approvalStatus === "pending_approval" && (
                  <Text>
                    Waiting for approval before this shop can receive visits or
                    orders.
                  </Text>
                )}
                {"rejectionReason" in shop && shop.rejectionReason && (
                  <Card className="gap-2 bg-mascot-peach">
                    <Text
                      role="heading"
                      variant="label-medium"
                      color="midnight"
                    >
                      Rejection reason
                    </Text>
                    <Text color="charcoal" selectable>
                      {shop.rejectionReason}
                    </Text>
                    {current && canEditShop(actor, shop) && (
                      <>
                        {change.error && (
                          <Text role="alert" color="charcoal">
                            {conflict
                              ? "This shop changed. Review the latest details before resubmitting."
                              : change.error.message}
                          </Text>
                        )}
                        <Button
                          disabled={change.isPending}
                          onPress={() => {
                            change.reset();
                            setEditing(shop);
                          }}
                        >
                          Correct details
                        </Button>
                        {hasPermission(user.role, "shops:resubmit") && (
                          <Button
                            variant="secondary"
                            loading={change.isPending}
                            onPress={() =>
                              change.mutate({
                                action: "resubmit",
                                body: { expectedVersion: shop.version },
                              })
                            }
                          >
                            Resubmit shop
                          </Button>
                        )}
                      </>
                    )}
                  </Card>
                )}
              </View>
              <View className="gap-2">
                <Text role="heading" variant="heading-sm" color="charcoal">
                  Contact
                </Text>
                <Card className="gap-3 p-4">
                  <Text
                    color="midnight"
                    variant="label-medium"
                    className="tabular-nums"
                  >
                    {shop.primaryPhone}
                  </Text>
                  {current && <ShopContactActions shop={shop} />}
                </Card>
              </View>
              <View className="gap-2">
                <Text role="heading" variant="heading-sm" color="charcoal">
                  Reference location
                </Text>
                <Card className="gap-2 p-4">
                  {current && mapsError && (
                    <Text role="alert">{mapsError}</Text>
                  )}
                  {current && shopMaps && (
                    <View className="h-44 overflow-hidden rounded-10">
                      <shopMaps.ShopMapCanvas
                        key={location.id}
                        shops={[shop]}
                        selectedShopId={shop.id}
                      />
                    </View>
                  )}
                  <Text color="midnight" variant="label-medium">
                    {shop.addressLine ?? "No address provided"}
                  </Text>
                  <Text className="tabular-nums">
                    {location.latitude}, {location.longitude}
                  </Text>
                  <Text>
                    {location.trustStatus === "trusted"
                      ? "Trusted location"
                      : "Untrusted location"}
                  </Text>
                </Card>
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
