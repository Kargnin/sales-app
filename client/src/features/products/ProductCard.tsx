import { Pressable } from "react-native";
import type { Product } from "@sales-app/shared";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { formatCurrency } from "../../lib/format";

interface ProductCardProps {
  product: Product;
  compact: boolean;
  onIntent: () => void;
  onPress: () => void;
}

export function ProductCard({
  product,
  compact,
  onIntent,
  onPress,
}: ProductCardProps) {
  const price = formatCurrency(product.sellingPrice);
  return (
    <Pressable
      className="grow p-1.5 active:opacity-70"
      onPressIn={onIntent}
      onFocus={onIntent}
      onPress={onPress}
      accessibilityLabel={`${product.name}, ${price}${product.archivedAt ? ", Archived" : ""}`}
      accessibilityRole="button"
    >
      <Card
        className={`grow justify-between gap-3 py-4 ${compact ? "px-2" : "px-4"}`}
      >
        <Text variant="label-medium" color="charcoal" numberOfLines={3}>
          {product.name}
        </Text>
        {product.archivedAt && (
          <Text
            variant="caption"
            color="charcoal"
            className="self-start rounded-pill bg-stone-border px-2 py-1"
          >
            Archived
          </Text>
        )}
        <Text
          variant={compact ? "label-medium" : "heading-sm"}
          color="midnight"
          className="font-body-semibold"
        >
          {price}
        </Text>
      </Card>
    </Pressable>
  );
}
