import { useState } from "react";
import { ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { entityIdSchema } from "@sales-app/shared";
import { PageHeader } from "../../src/components/layout/page-header";
import { LoadError } from "../../src/components/shared/LoadError";
import { Button } from "../../src/components/ui/button";
import { Text } from "../../src/components/ui/text";
import { VisitConfirmation } from "../../src/features/visits/visit-confirmation";
import {
  LinkedOrder,
  VisitSummary,
} from "../../src/features/visits/visit-details";
import { VisitEvidence } from "../../src/features/visits/visit-evidence";
import { VisitPhoto } from "../../src/features/visits/visit-photo";
import {
  useVisitReview,
  type VisitAction,
} from "../../src/hooks/queries/useVisits";
import { useOnline } from "../../src/hooks/useOnline";

function Unavailable() {
  return (
    <View className="flex-1 bg-canvas">
      <PageHeader title="Visit details" />
      <Text className="self-center p-4" role="alert">
        This visit is unavailable.
      </Text>
    </View>
  );
}

export default function VisitDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return entityIdSchema.safeParse(id).success ? (
    <Review key={id} id={id} />
  ) : (
    <Unavailable />
  );
}

type Confirmation = { action: VisitAction; orderVersion?: number };

function Review({ id }: { id: string }) {
  const online = useOnline();
  const insets = useSafeAreaInsets();
  const { detail, decision, denied, conflict } = useVisitReview(id);
  const [confirmation, setConfirmation] = useState<Confirmation>();
  if (denied) return <Unavailable />;
  const { data: visit, isFetching, error, refetch } = detail;
  const receipt = decision.data;
  // Never show the previous status or holds after an acknowledged action,
  // even if the following detail refresh fails.
  const stale =
    receipt &&
    ("reviewStatus" in receipt
      ? visit?.reviewStatus !== receipt.reviewStatus
      : visit?.sessionStatus !== "force_closed");
  const changed =
    confirmation &&
    (confirmation.orderVersion !== visit?.order?.version ||
      (confirmation.action === "force-close"
        ? !visit?.canForceClose
        : !visit?.canReview));
  const disabled = !online || !!error || isFetching || decision.isPending;
  function begin(action: VisitAction) {
    decision.reset();
    setConfirmation({ action, orderVersion: visit?.order?.version });
  }
  const close = () => setConfirmation(undefined);
  const onOrder = (orderId: string) =>
    router.push({ pathname: "/(admin)/orders/[id]", params: { id: orderId } });
  const actionable =
    visit && !stale && (visit.canReview || visit.canForceClose);

  const confirming = visit && confirmation && !changed && !conflict;
  const feedback = !online ? (
    <Text role="alert">
      {visit && !stale
        ? "You’re offline. Showing saved details. Reconnect to review this visit."
        : "Reconnect to load the latest visit details."}
    </Text>
  ) : error || (stale && !isFetching) ? (
    <LoadError
      message={
        confirming
          ? "Couldn’t refresh the visit status. Retry checks the status without submitting a decision."
          : visit && !stale
            ? "Couldn’t refresh. Showing saved visit details."
            : "Couldn’t load the latest visit details."
      }
      onRetry={refetch}
      retrying={isFetching}
    />
  ) : confirming && isFetching ? (
    <Text role="status">Checking visit status…</Text>
  ) : null;

  return (
    <View className="flex-1 bg-canvas">
      <PageHeader
        title="Visit details"
        refreshing={isFetching}
        onRefresh={online ? refetch : undefined}
      />
      <ScrollView
        key={String(!!(receipt || conflict || changed))}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{
          paddingBottom: actionable ? 16 : insets.bottom + 16,
        }}
        className="flex-1"
      >
        <View className="w-full max-w-4xl self-center p-4 gap-4">
          {receipt && (
            <Text
              role="status"
              accessibilityLiveRegion="polite"
              variant="label-medium"
              color="midnight"
            >
              {"reviewStatus" in receipt
                ? receipt.reviewStatus === "admin_accepted"
                  ? "Visit accepted by Admin."
                  : "Visit rejected by Admin."
                : "Session force-closed."}
            </Text>
          )}
          {(conflict || changed) && (
            <Text role="alert">
              This visit or its order changed. Check the latest details before
              deciding.
            </Text>
          )}
          {!confirming && feedback}
          {online && isFetching && (detail.isPending || stale) ? (
            <View
              accessible
              accessibilityLabel="Loading visit details"
              className="gap-3"
            >
              <View className="bg-stone-border h-48 rounded-10" />
              <View className="bg-stone-border h-64 rounded-10" />
            </View>
          ) : null}
          {stale &&
            "orders" in receipt &&
            receipt.orders.map((order) => (
              <LinkedOrder key={order.id} order={order} onOrder={onOrder} />
            ))}
          {visit && !stale && (
            <View className="gap-4 md:flex-row">
              <View className="gap-4 md:flex-1 min-w-0">
                <VisitSummary
                  visit={visit}
                  onShop={() =>
                    router.push({
                      pathname: "/(admin)/shops/[id]",
                      params: { id: visit.shopId },
                    })
                  }
                  onSalesman={() =>
                    router.push({
                      pathname: "/(admin)/team/[id]",
                      params: { id: visit.salesmanId },
                    })
                  }
                />
                <LinkedOrder order={visit.order} onOrder={onOrder} />
              </View>
              <View className="gap-4 md:flex-1 min-w-0">
                <VisitEvidence
                  visit={visit}
                  photo={
                    visit.photoDimensions && (
                      <VisitPhoto
                        id={id}
                        dimensions={visit.photoDimensions}
                        online={online}
                        onImageError={refetch}
                      />
                    )
                  }
                />
              </View>
            </View>
          )}
        </View>
      </ScrollView>
      {actionable && (
        <View
          className="border-t border-stone-border bg-surface"
          style={{ paddingBottom: insets.bottom }}
        >
          <View className="w-full max-w-4xl self-center px-4 py-3 flex-row gap-3">
            {visit.canForceClose && (
              <Button
                className="flex-1 px-3"
                variant="secondary"
                disabled={disabled}
                onPress={() => begin("force-close")}
              >
                Force-close session
              </Button>
            )}
            {visit.canReview && (
              <>
                <Button
                  className="flex-1 px-2"
                  variant="secondary"
                  disabled={disabled}
                  onPress={() => begin("reject")}
                >
                  Reject visit
                </Button>
                <Button
                  className="flex-1 px-2"
                  disabled={disabled}
                  onPress={() => begin("accept")}
                >
                  Accept visit
                </Button>
              </>
            )}
          </View>
        </View>
      )}
      {confirming && (
        <VisitConfirmation
          visit={visit}
          action={confirmation.action}
          pending={decision.isPending}
          disabled={disabled}
          feedback={
            feedback ??
            (decision.error && (
              <Text role="alert">{decision.error.message}</Text>
            ))
          }
          onClose={close}
          onSubmit={(reason) =>
            decision.mutate(
              { action: confirmation.action, reason },
              { onSuccess: close },
            )
          }
        />
      )}
    </View>
  );
}
