import { useState, type ReactNode } from "react";
import { Linking, View } from "react-native";
import type {
  ShopReferenceLocationRevision,
  ReferenceLocationProposal,
} from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { formatTimestamp } from "../../lib/format";
import { Text } from "../../components/ui/text";

const sources = {
  device_current: "Current device location",
  manual: "Manual pin",
  geocoded: "From address",
};
const mockLabels = {
  mocked: "Mock location detected",
  not_mocked: "No mock location detected",
  unknown: "Mock detection unavailable",
};

export function OpenInMaps({
  location,
  label,
}: {
  location: Pick<ReferenceLocationProposal, "latitude" | "longitude">;
  label?: string;
}) {
  const [failed, setFailed] = useState(false);
  const coordinates = `${location.latitude},${location.longitude}`;
  const openMaps = async () => {
    setFailed(false);
    try {
      await Linking.openURL(
        `https://www.google.com/maps/search/?api=1&query=${coordinates}`,
      );
    } catch {
      setFailed(true);
    }
  };
  return (
    <>
      {failed && <Text role="alert">Couldn’t open Maps on this device.</Text>}
      <Button variant="secondary" accessibilityLabel={label} onPress={openMaps}>
        Open in Maps
      </Button>
    </>
  );
}

export function LocationEvidence({
  location,
  children,
}: {
  location: ShopReferenceLocationRevision;
  children?: ReactNode;
}) {
  return (
    <Card className="gap-3">
      <Text variant="heading-sm" color="charcoal" role="heading">
        Reference location
      </Text>
      <View className="gap-1">
        <Text variant="label-medium" color="midnight">
          {location.latitude}, {location.longitude}
        </Text>
        <Text>
          {sources[location.source]} · Revision {location.revisionNumber}
        </Text>
        <Text>
          {location.confirmationStatus === "pending"
            ? "Awaiting confirmation"
            : "Confirmed"}
          {" · "}
          {location.trustStatus === "trusted" ? "Trusted" : "Untrusted"}
        </Text>
        {location.confirmedAt && (
          <Text variant="caption">
            Confirmed on {formatTimestamp(location.confirmedAt)}
          </Text>
        )}
      </View>
      {location.source === "device_current" && (
        <DeviceLocationEvidence location={location} />
      )}
      <Text variant="caption">
        Received · {formatTimestamp(location.serverReceivedAt)}
      </Text>
      {children}
      <OpenInMaps location={location} />
    </Card>
  );
}

export function DeviceLocationEvidence({
  location,
}: {
  location: Omit<
    Extract<ReferenceLocationProposal, { source: "device_current" }>,
    "reportedHorizontalAccuracyM"
  > & {
    reportedHorizontalAccuracyM: number | null;
  };
}) {
  return (
    <View className="bg-surface-recessed rounded-10 p-3 gap-1">
      <Text variant="label-medium">
        Reported accuracy{" "}
        {location.reportedHorizontalAccuracyM === null
          ? "unavailable"
          : `${location.reportedHorizontalAccuracyM} m`}
      </Text>
      <Text>
        Requested accuracy ·{" "}
        {location.requestedAccuracy === "high" ? "High" : "Highest"}
      </Text>
      <Text>
        {location.permissionPrecision === "precise"
          ? "Precise permission"
          : "Approximate permission"}
      </Text>
      <Text>{mockLabels[location.mockedSignal]}</Text>
      <Text variant="caption">
        GPS fix · {formatTimestamp(location.fixTime)}
      </Text>
    </View>
  );
}
