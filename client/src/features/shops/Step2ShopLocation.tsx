import { useState } from "react";
import { View } from "react-native";
import { useController, useFormContext } from "react-hook-form";
import type { Shop } from "@sales-app/shared";
import { FormInput, FormInputController } from "../../components/shared";
import { Text } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import {
  captureCurrentLocation,
  shopFormSchema,
  type ShopDraft,
} from "./shop-form";
import { getShopMaps } from "./maps";

const blankPin = { source: "manual", latitude: "", longitude: "" } as const;

export function Step2ShopLocation({
  current,
}: { current?: Shop["referenceLocation"] } = {}) {
  const {
    control,
    formState: { errors },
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
  const [showMap, setShowMap] = useState(false);
  const [locating, setLocating] = useState(false);
  const [captureError, setCaptureError] = useState(false);
  const locationErrors = errors.referenceLocation;
  const position = shopFormSchema.shape.referenceLocation.safeParse(proposal);

  const capture = async () => {
    setLocating(true);
    setCaptureError(false);
    try {
      onChange(await captureCurrentLocation());
    } catch {
      setCaptureError(true);
    } finally {
      setLocating(false);
    }
  };

  return (
    <View className="gap-4 py-4">
      <Text variant="heading" color="charcoal">
        Location Details
      </Text>
      <FormInputController
        control={control}
        name="addressLine"
        label="Address (optional)"
        placeholder="Street, area, city"
        maxLength={240}
      />
      <Text variant="label-medium" color="charcoal">
        Reference location
      </Text>
      {current && !proposal && (
        <>
          <Text>
            {current.latitude}, {current.longitude}
          </Text>
          <Button variant="secondary" onPress={() => onChange(blankPin)}>
            Replace location
          </Button>
        </>
      )}
      {proposal && (
        <>
          {current && (
            <Text>Replacing the location requires a new confirmation.</Text>
          )}
          {proposal.source === "manual" ? (
            <View className="flex-row gap-3">
              {(["latitude", "longitude"] as const).map((axis) => (
                <View key={axis} className="flex-1">
                  <FormInput
                    label={axis === "latitude" ? "Latitude" : "Longitude"}
                    value={proposal[axis]}
                    onChangeText={(text) =>
                      onChange({ ...proposal, [axis]: text })
                    }
                    error={locationErrors?.[axis]?.message}
                    editable={!locating}
                    required
                  />
                </View>
              ))}
            </View>
          ) : (
            <>
              <Text>
                {proposal.latitude}, {proposal.longitude}
              </Text>
              <Text>
                Device reading · accuracy {proposal.reportedHorizontalAccuracyM}{" "}
                m
              </Text>
              <Button
                variant="secondary"
                disabled={locating}
                onPress={() => onChange(blankPin)}
              >
                Enter coordinates manually
              </Button>
            </>
          )}
          {locationErrors?.message && (
            <Text role="alert">{locationErrors.message}</Text>
          )}
          {(shopMaps || mapsError) && (
            <>
              <Button variant="secondary" loading={locating} onPress={capture}>
                Use current location
              </Button>
              {captureError && (
                <Text role="alert">
                  Couldn’t get a current reading. Check location permission and
                  try again.
                </Text>
              )}
            </>
          )}
          {mapsError && <Text role="alert">{mapsError}</Text>}
          {shopMaps && (
            <>
              <Button
                variant="secondary"
                disabled={locating}
                onPress={() => setShowMap(true)}
              >
                Pick on map
              </Button>
              {showMap && (
                <shopMaps.LocationPickerModal
                  initialLocation={position.success ? position.data : current}
                  onClose={() => setShowMap(false)}
                  onConfirmLocation={({ latitude, longitude }) => {
                    onChange({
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
              disabled={locating}
              onPress={() => resetField("referenceLocation")}
            >
              Keep current location
            </Button>
          )}
        </>
      )}
    </View>
  );
}
