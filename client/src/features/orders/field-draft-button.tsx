import { router } from "expo-router";
import { Button } from "../../components/ui/button";
import { useOrderDraft } from "../../stores/orderDraft";

export function FieldDraftButton() {
  const pending = useOrderDraft((state) => state.submissionId);
  const unreadable = useOrderDraft((state) => state.unreadable);
  const count = useOrderDraft((state) => state.items.length);
  if (!pending && !count && !unreadable) return null;
  return (
    <Button
      className="mx-4 mb-3"
      onPress={() => router.push("/field/orders/new")}
    >
      {pending
        ? "Check submission"
        : unreadable
          ? "Check saved order"
          : "Resume order draft"}
    </Button>
  );
}
