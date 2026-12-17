import type { ReactNode } from "react";
import { View } from "react-native";
import type { AdminVisitDetail } from "@sales-app/shared";
import { Card } from "../../components/ui/card";
import { formatTimestamp } from "../../lib/format";
import { Text } from "../../components/ui/text";
import {
  DeviceLocationEvidence,
  LocationEvidence,
  OpenInMaps,
} from "../shops/location-evidence";

const photoReasons = {
  permission_denied: "Camera permission denied",
  camera_unavailable: "Camera unavailable",
  capture_failed: "Capture failed",
  upload_failed: "Upload failed",
};
const metres = (distance: number) => `${Number(distance.toFixed(2))} m`;

export function VisitEvidence({
  visit,
  photo,
}: {
  visit: AdminVisitDetail;
  photo: ReactNode;
}) {
  const { evidence, reference } = visit;
  const [first, second] = evidence?.readings ?? [];
  return (
    <>
      <Card className="gap-2">
        <Text variant="heading-sm" color="charcoal" role="heading">
          Visit evidence
        </Text>
        <Text>
          Verification policy v{visit.policyVersion} · {visit.readingCount} of 2
          GPS readings
        </Text>
        {evidence ? (
          <>
            <Text>Captured {formatTimestamp(evidence.evidenceCapturedAt)}</Text>
            <Text>
              Received by server {formatTimestamp(evidence.serverReceivedAt)}
            </Text>
            {first && second && evidence.interReadingDistanceM !== null ? (
              <Text variant="label-medium" color="midnight">
                Readings {metres(evidence.interReadingDistanceM)} apart ·{" "}
                {Math.abs(first.ageAtCaptureMs - second.ageAtCaptureMs) / 1000}{" "}
                s between fixes
              </Text>
            ) : (
              <Text>Two readings are needed to compare positions.</Text>
            )}
          </>
        ) : (
          <Text>
            {visit.evidencePurgedAt
              ? `Photo and GPS evidence removed ${formatTimestamp(visit.evidencePurgedAt)}.`
              : "Detailed evidence unavailable."}
          </Text>
        )}
        <View className="border-t border-stone-border pt-3 gap-2">
          <Text variant="label-medium" color="midnight">
            {visit.hadLivePhoto ? "Live camera photo" : "No live camera photo"}
          </Text>
          {visit.missingPhotoReason && (
            <Text>{photoReasons[visit.missingPhotoReason]}</Text>
          )}
          {evidence?.photo.source === "live_camera" && (
            <Text>
              Photo taken {formatTimestamp(evidence.photo.capturedAt)}
            </Text>
          )}
          {visit.photoAvailable
            ? photo
            : visit.hadLivePhoto && <Text>Photo unavailable.</Text>}
        </View>
      </Card>
      {reference ? (
        <LocationEvidence location={reference} />
      ) : (
        <Text>Shop reference unavailable.</Text>
      )}
      {evidence?.readings.map((reading, index) => (
        <Card key={index} className="gap-2">
          <Text variant="heading-sm" role="heading" color="charcoal">
            GPS reading {index + 1}
          </Text>
          <Text variant="label-medium" color="midnight">
            {reading.latitude}, {reading.longitude}
          </Text>
          <Text>Distance to shop · {metres(reading.distanceToShopM)}</Text>
          <Text>Age at capture · {reading.ageAtCaptureMs / 1000} s</Text>
          <DeviceLocationEvidence
            location={{ ...reading, fixTime: reading.fixTimestamp }}
          />
          <OpenInMaps
            location={reading}
            label={`Open reading ${index + 1} in Maps`}
          />
        </Card>
      ))}
    </>
  );
}
