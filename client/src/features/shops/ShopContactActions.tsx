import { useState } from "react";
import { Linking, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { isAvailableShop, type Shop } from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";

export function ShopContactActions({
  shop,
  disabled,
}: {
  shop: Shop;
  disabled?: boolean;
}) {
  const [error, setError] = useState("");
  if (!isAvailableShop(shop)) return null;
  const { name, primaryPhone, referenceLocation } = shop;
  const { latitude, longitude } = referenceLocation;
  const actions = [
    {
      title: "Call",
      label: `Call ${name}`,
      icon: "call-outline",
      url: `tel:${primaryPhone}`,
    },
    {
      title: "WhatsApp",
      label: `WhatsApp ${name}`,
      icon: "logo-whatsapp",
      url: `https://wa.me/${primaryPhone.slice(1)}`,
    },
    {
      title: "Directions",
      label: `Directions to ${name}`,
      icon: "navigate-outline",
      url: `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`,
    },
  ] as const;

  async function open(url: string) {
    setError("");
    try {
      await Linking.openURL(url);
    } catch {
      setError("Couldn’t open this link on your device.");
    }
  }
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-2">
        {actions.map(({ title, icon, label, url }) => (
          <Button
            key={title}
            variant="secondary"
            className="grow flex-col gap-1 px-2 py-2"
            accessibilityLabel={label}
            disabled={disabled}
            onPress={() => open(url)}
          >
            <Ionicons name={icon} size={20} />
            <Text variant="label-medium" color="midnight" selectable={false}>
              {title}
            </Text>
          </Button>
        ))}
      </View>
      {error && <Text role="alert">{error}</Text>}
    </View>
  );
}
