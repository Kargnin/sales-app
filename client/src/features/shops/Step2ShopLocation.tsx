import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, Modal, View } from "react-native";
import { useIsFocused } from "expo-router";
import { useController, useFormContext } from "react-hook-form";
import type { Shop } from "@sales-app/shared";
import { FormInput, FormInputController } from "../../components/shared";
import { Text } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { DeviceLocationEvidence } from "./location-evidence";
import {
  captureCurrentLocation,
  type CaptureFailure,
} from "./capture-location";
import { shopFormSchema, type ShopDraft } from "./shop-form";
import { getShopMaps } from "./maps";

const blankPin = { source: "manual", latitude: "", longitude: "" } as const;

export function Step2ShopLocation({
  current,
  disabled = false,
}: {
  current?: Shop["referenceLocation"];
  disabled?: boolean;
} = {}) {
  const {
    control,
    formState: { errors, isSubmitting },
    resetField,
  } = useFormContext<ShopDraft>();
  const {
    field: { value: proposal, onChange },
  } = useController({
    name: "referenceLocation",
    control,
    defaultValue: current ? undefined : blankPin,
  });
  const { shopMaps, mapsError } = getShopMaps();
  const focused = useIsFocused();
  const [showMap, setShowMap] = useState(false);
  const [locating, setLocating] = useState(false);
  const [captureError, setCaptureError] = useState<CaptureFailure>();
  const request = useRef(0);
  const locationErrors = errors.referenceLocation;
  const busy = disabled || isSubmitting || locating;

  // Expo's one-shot request cannot be aborted. Ignore late fixes after
  // cancelling or leaving the screen, including switching Admin tabs.
  useEffect(() => {
    if (!focused) {
      setShowMap(false);
      setLocating(false);
    }
    return () => {
      request.current++;
    };
  }, [focused]);

  const cancel = () => {
    request.current++;
    setLocating(false);
  };
  const capture = async () => {
    const id = ++request.current;
    setLocating(true);
    setCaptureError(undefined);
    const result = await captureCurrentLocation();
    if (request.current !== id) return;
    setLocating(false);
    if (result.ok) onChange(result.proposal);
    else setCaptureError(result);
  };
  const change = (value: ShopDraft["referenceLocation"]) => {
    setCaptureError(undefined);
    onChange(value);
  };

  return (
    <View className="gap-4 py-4">
      <Text variant="heading" color="charcoal" role="heading">
        Location Details
      </Text>
      <FormInputController
        control={control}
        name="addressLine"
        label="Address (optional)"
        placeholder="Street, area, city"
        maxLength={240}
        editable={!busy}
      />
      <Text variant="label-medium" color="charcoal">
        Reference location
      </Text>
      {current && !proposal && (
        <>
          <Text>
            {current.latitude}, {current.longitude} · Revision{" "}
            {current.revisionNumber}
          </Text>
          <Button
            variant="secondary"
            disabled={busy}
            onPress={() => change(blankPin)}
          >
            Replace location
          </Button>
        </>
      )}
      {proposal && (
        <>
          {current && (
            <Text>
              Saving a replacement creates a new, untrusted revision that needs
              separate confirmation.
            </Text>
          )}
          {proposal.source === "manual" ? (
            <View className="gap-2">
              <View className="flex-row flex-wrap gap-3">
                {(["latitude", "longitude"] as const).map((axis) => (
                  <View key={axis} className="flex-1 min-w-32">
                    <FormInput
                      label={axis === "latitude" ? "Latitude" : "Longitude"}
                      value={proposal[axis]}
                      onChangeText={(text) =>
                        change({ ...proposal, [axis]: text })
                      }
                      error={locationErrors?.[axis]?.message}
                      editable={!busy}
                      required
                    />
                  </View>
                ))}
              </View>
              <Text variant="caption">
                Enter both coordinates in decimal degrees. Manual coordinates
                stay untrusted after confirmation.
              </Text>
            </View>
          ) : (
            <>
              <View className="gap-1">
                <Text variant="label-medium">Current device location</Text>
                <Text>
                  {proposal.latitude}, {proposal.longitude}
                </Text>
                <DeviceLocationEvidence location={proposal} />
              </View>
              <Button
                variant="secondary"
                disabled={busy}
                onPress={() => change(blankPin)}
              >
                Enter coordinates manually
              </Button>
            </>
          )}
          {locationErrors?.message && (
            <Text role="alert">{locationErrors.message}</Text>
          )}
          {captureError && <Text role="alert">{captureError.message}</Text>}
          {captureError?.needsSettings && (
            <Button
              variant="secondary"
              disabled={busy}
              onPress={() => {
                void Linking.openSettings().catch(() =>
                  setCaptureError({
                    ok: false,
                    message:
                      "Couldn’t open Settings. Allow location access in your device settings and retry.",
                  }),
                );
              }}
            >
              Open Settings
            </Button>
          )}
          {(shopMaps || mapsError) && (
            <Button variant="secondary" disabled={busy} onPress={capture}>
              {captureError ? "Retry current location" : "Use current location"}
            </Button>
          )}
          {focused && locating && (
            <Modal transparent onRequestClose={cancel}>
              <View className="flex-1 items-center justify-center bg-midnight/50 px-5">
                <View className="bg-surface rounded-10 p-5 gap-4 w-full max-w-sm">
                  <ActivityIndicator />
                  <Text
                    className="text-center"
                    accessibilityLiveRegion="polite"
                  >
                    Getting current location…
                  </Text>
                  <Button variant="secondary" onPress={cancel}>
                    Cancel location request
                  </Button>
                </View>
              </View>
            </Modal>
          )}
          {mapsError && <Text role="alert">{mapsError}</Text>}
          {shopMaps && (
            <>
              <Button
                variant="secondary"
                disabled={busy}
                onPress={() => setShowMap(true)}
              >
                Pick on map
              </Button>
              {focused && showMap && (
                <shopMaps.LocationPickerModal
                  initialLocation={
                    shopFormSchema.shape.referenceLocation.safeParse(proposal)
                      .data ?? current
                  }
                  onClose={() => setShowMap(false)}
                  onConfirmLocation={({ latitude, longitude }) => {
                    change({
                      source: "manual",
                      latitude: String(latitude),
                      longitude: String(longitude),
                    });
                    setShowMap(false);
                  }}
                />
              )}
            </>
          )}
          {current && (
            <Button
              variant="secondary"
              disabled={busy}
              onPress={() => {
                setCaptureError(undefined);
                resetField("referenceLocation");
              }}
            >
              Keep current location
            </Button>
          )}
        </>
      )}
    </View>
  );
}
