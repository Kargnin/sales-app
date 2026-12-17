import { router } from "expo-router";
import { Button } from "../../components/ui/button";
import { useOrderDraft } from "../../stores/orderDraft";

// Mount the list under a first cross-tab entry. Submission replaces the form
// with detail, leaving a real list to return to before the previous tab.
export function openNewOrder(shopId?: string) {
  router.push(
    { pathname: "/(admin)/orders/new", params: shopId ? { shopId } : {} },
    { withAnchor: true },
  );
}

export function NewOrderButton() {
  const count = useOrderDraft((state) => state.items.length);
  const pending = useOrderDraft((state) => state.submissionId);
  return (
    <Button className="px-4 shrink" onPress={() => openNewOrder()}>
      {pending ? "Check submission" : count ? "Resume draft" : "New Order"}
    </Button>
  );
}
