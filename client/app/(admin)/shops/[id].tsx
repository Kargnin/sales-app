import { useState } from "react";
import { View, ScrollView, Share, Linking } from "react-native";
import { Stack, useLocalSearchParams, useNavigation } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  hasPermission,
  shopSchema,
  updateShopSchema,
  type Shop,
} from "@sales-app/shared";
import { Text } from "../../../src/components/ui/text";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { useShop } from "../../../src/hooks/queries/useShops";
import { usePrivateKey } from "../../../src/hooks/usePrivateKey";
import { useCommand } from "../../../src/hooks/useCommand";
import { useEditGuard } from "../../../src/hooks/useEditGuard";
import {
  Step1ShopIdentity,
  Step2ShopLocation,
  getShopMaps,
} from "../../../src/features/shops";
import { approvalLabels } from "../../../src/features/shops/ShopCard";
import { editShopFormSchema } from "../../../src/features/shops/shop-form";
import { useAuthStore } from "../../../src/stores/authStore";
import { ApiError, setApiErrors } from "../../../src/lib/apiClient";

const locationSources = {
  device_current: "Current device location",
  manual: "Manual pin",
  geocoded: "From address",
};

function EditShopForm({ shop, onClose }: { shop: Shop; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const key = usePrivateKey("shops");
  const submit = useCommand(key);
  const methods = useForm({
    resolver: zodResolver(editShopFormSchema),
    defaultValues: {
      name: shop.name,
      primaryPhone: shop.primaryPhone,
      addressLine: shop.addressLine ?? "",
    },
  });
  const {
    handleSubmit,
    setError,
    formState: { errors, isDirty, isSubmitting },
  } = methods;

  const save = async () => {
    if (isSubmitting) return false;
    let saved = false;
    await handleSubmit(
      async ({ name, primaryPhone, addressLine, referenceLocation }) => {
        const changes = {
          ...(name !== shop.name && { name }),
          ...(primaryPhone !== shop.primaryPhone && { primaryPhone }),
          ...(addressLine !== shop.addressLine && { addressLine }),
          ...(referenceLocation && { referenceLocation }),
        };
        if (!Object.keys(changes).length) {
          setError("root", { message: "Change a shop detail before saving." });
          return;
        }
        try {
          const updated = await submit(`/api/shops/${shop.id}`, shopSchema, {
            method: "PATCH",
            body: updateShopSchema.parse({
              expectedVersion: shop.version,
              ...changes,
            }),
          });
          queryClient.setQueryData([...key, shop.id], updated);
          void queryClient.invalidateQueries({ queryKey: key });
          saved = true;
          onClose();
        } catch (error) {
          if (
            error instanceof ApiError &&
            error.status === 409 &&
            error.current !== undefined
          ) {
            void queryClient.invalidateQueries({ queryKey: key });
            setError("root", {
              message:
                "This shop has changed. Discard your edits and reopen the latest version.",
            });
          } else {
            setApiErrors(error, setError);
          }
        }
      },
    )();
    return saved;
  };

  const { ConfirmationModal, handleBackPress } = useEditGuard({
    isEditing: true,
    hasChanges: isDirty,
    onSave: save,
    onDiscard: onClose,
    navigation,
  });

  return (
    <FormProvider {...methods}>
      <Stack.Screen options={{ title: "Edit Shop" }} />
      <ScrollView
        className="flex-1 bg-canvas"
        contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
      >
        <View className="px-4 max-w-xl self-center w-full gap-3">
          <Step1ShopIdentity />
          <Step2ShopLocation current={shop.referenceLocation} />
          {errors.root?.message && (
            <Text role="alert">{errors.root.message}</Text>
          )}
          <Button disabled={!isDirty} loading={isSubmitting} onPress={save}>
            Save changes
          </Button>
          <Button
            variant="secondary"
            disabled={isSubmitting}
            onPress={handleBackPress}
          >
            Cancel
          </Button>
        </View>
      </ScrollView>
      {ConfirmationModal}
    </FormProvider>
  );
}

export default function ShopDetailScreen() {
  const { shopMaps, mapsError } = getShopMaps();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { data: shop, isLoading, error, refetch } = useShop(id);
  const canEdit = useAuthStore(
    (state) => state.user && hasPermission(state.user.role, "shops:edit"),
  );
  // Retain the version that the user actually started editing across refetches.
  const [editing, setEditing] = useState<Shop | null>(null);
  const [actionError, setActionError] = useState("");

  if (editing)
    return <EditShopForm shop={editing} onClose={() => setEditing(null)} />;
  if (isLoading) {
    return (
      <View
        className="flex-1 bg-canvas gap-4 px-4 pt-4"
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

  const location = shop?.referenceLocation;
  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}
      contentInsetAdjustmentBehavior="automatic"
    >
      <Stack.Screen options={{ title: "Shop Details" }} />
      <View className="px-4 pt-4 gap-4 max-w-xl self-center w-full">
        {error && (
          <Card className="gap-3">
            <Text role="alert">{error.message}</Text>
            <Button variant="secondary" onPress={() => refetch()}>
              Retry
            </Button>
          </Card>
        )}
        {shop && location && (
          <>
            <View className="gap-1">
              <Text variant="heading" color="charcoal">
                {shop.name}
              </Text>
              <Text>
                {approvalLabels[shop.approvalStatus]}
                {shop.archivedAt && " · Archived"}
              </Text>
            </View>
            <Card className="gap-3">
              <Text variant="heading-sm" color="charcoal">
                Business Information
              </Text>
              <Text>{shop.primaryPhone}</Text>
              {shop.addressLine && <Text>{shop.addressLine}</Text>}
              <View className="flex-row flex-wrap gap-2">
                <Button
                  variant="secondary"
                  onPress={() => openLink(`tel:${shop.primaryPhone}`)}
                >
                  Call shop
                </Button>
                <Button
                  variant="secondary"
                  onPress={() =>
                    openLink(`https://wa.me/${shop.primaryPhone.slice(1)}`)
                  }
                >
                  WhatsApp
                </Button>
                <Button
                  variant="secondary"
                  onPress={() =>
                    Share.share({
                      message: [shop.name, shop.primaryPhone, shop.addressLine]
                        .filter(Boolean)
                        .join("\n"),
                    }).catch(() =>
                      setActionError("Unable to share shop details."),
                    )
                  }
                >
                  Share
                </Button>
              </View>
            </Card>
            <Card className="gap-3">
              <Text variant="heading-sm" color="charcoal">
                Reference location
              </Text>
              <Text>
                {location.latitude}, {location.longitude}
              </Text>
              <Text>
                {locationSources[location.source]} · Revision{" "}
                {location.revisionNumber}
              </Text>
              {location.source === "device_current" && (
                <Text>
                  Reported accuracy {location.reportedHorizontalAccuracyM} m
                </Text>
              )}
              <Text>
                {location.confirmationStatus === "pending"
                  ? "Awaiting confirmation"
                  : "Confirmed"}
                {" · "}
                {location.trustStatus === "trusted" ? "Trusted" : "Untrusted"}
              </Text>
              {mapsError && <Text role="alert">{mapsError}</Text>}
              {shopMaps && (
                <View className="h-44 rounded-xl overflow-hidden border border-stone-border">
                  <shopMaps.ShopMapCanvas
                    shops={[shop]}
                    selectedShopId={shop.id}
                  />
                </View>
              )}
              <Button
                variant="secondary"
                onPress={() =>
                  openLink(
                    `https://www.google.com/maps/search/?api=1&query=${location.latitude},${location.longitude}`,
                  )
                }
              >
                Open in Maps
              </Button>
            </Card>
            {actionError && <Text role="alert">{actionError}</Text>}
            {canEdit && !shop.archivedAt && (
              <Button onPress={() => setEditing(shop)}>Edit shop</Button>
            )}
          </>
        )}
      </View>
    </ScrollView>
  );
}
