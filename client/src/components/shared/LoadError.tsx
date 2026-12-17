import { Card } from "../ui/card";
import { Button } from "../ui/button";
import { Text } from "../ui/text";

export function LoadError({
  message,
  onRetry,
  retrying,
}: {
  message: string;
  onRetry: () => void;
  retrying?: boolean;
}) {
  return (
    <Card className="gap-3 border-ember-orange">
      <Text accessibilityRole="alert" color="charcoal">
        {message}
      </Text>
      <Button variant="secondary" loading={retrying} onPress={onRetry}>
        Retry
      </Button>
    </Card>
  );
}
