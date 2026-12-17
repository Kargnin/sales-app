import { useState } from "react";
import { Modal, View } from "react-native";
import MapView, { Marker, type LatLng } from "react-native-maps";
import { useReducedMotion } from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "../../../components/ui/text";
import { Button } from "../../../components/ui/button";

interface LocationPickerModalProps {
  initialLocation?: LatLng;
  onClose: () => void;
  onConfirmLocation: (pin: LatLng) => void;
}

export function LocationPickerModal({
  initialLocation,
  onClose,
  onConfirmLocation,
}: LocationPickerModalProps) {
  const reducedMotion = useReducedMotion();
  const [pin, setPin] = useState<LatLng>();
  return (
    <Modal
      animationType={reducedMotion ? "none" : "slide"}
      onRequestClose={onClose}
    >
      <SafeAreaView style={{ flex: 1 }}>
        <MapView
          style={{ flex: 1 }}
          loadingEnabled
          toolbarEnabled={false}
          initialRegion={
            initialLocation && {
              latitude: initialLocation.latitude,
              longitude: initialLocation.longitude,
              latitudeDelta: 0.01,
              longitudeDelta: 0.01,
            }
          }
          onPress={(event) => setPin(event.nativeEvent.coordinate)}
        >
          {pin && (
            <Marker
              coordinate={pin}
              testID="shop-location-pin"
              draggable
              onDragEnd={(event) => setPin(event.nativeEvent.coordinate)}
            />
          )}
        </MapView>
        <View className="gap-3 p-4 bg-canvas">
          <Text variant="label-medium" accessibilityLiveRegion="polite">
            {pin
              ? `${pin.latitude}, ${pin.longitude}`
              : "Tap the map to place the shop pin."}
          </Text>
          {pin && (
            <Text variant="caption">
              Drag the pin or tap again to move it. This saves manual
              coordinates.
            </Text>
          )}
          <Button disabled={!pin} onPress={() => pin && onConfirmLocation(pin)}>
            Use pin
          </Button>
          <Button variant="secondary" onPress={onClose}>
            Cancel
          </Button>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
