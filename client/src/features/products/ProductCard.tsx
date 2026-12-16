import { Pressable } from "react-native";
import type { Product } from "@sales-app/shared";
import { Card } from "../../components/ui/card";
import { Text } from "../../components/ui/text";
import { formatCurrency } from "../../lib/format";

interface ProductCardProps {
  product: Product;
  onIntent: () => void;
  onPress: () => void;
}

export function ProductCard({ product, onIntent, onPress }: ProductCardProps) {
  const price = formatCurrency(product.sellingPrice);
  return (
    <Pressable
      className="flex-1 p-1.5 active:opacity-70"
      onPressIn={onIntent}
      onFocus={onIntent}
      onPress={onPress}
      accessibilityLabel={`${product.name}, ${price}`}
      accessibilityRole="button"
    >
      <Card className="flex-1 justify-between gap-3 p-4">
        <Text variant="label-medium" color="charcoal" numberOfLines={3}>
          {product.name}
        </Text>
        <Text variant="heading-sm" color="midnight">
          {price}
        </Text>
      </Card>
    </Pressable>
  );
}
