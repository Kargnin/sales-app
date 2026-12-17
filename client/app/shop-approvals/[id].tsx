import { useState } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { entityIdSchema } from "@sales-app/shared";
import { PageHeader } from "../../src/components/layout/page-header";
import { LoadError } from "../../src/components/shared/LoadError";
import { PageControls } from "../../src/components/shared/PageControls";
import { Button } from "../../src/components/ui/button";
import { Card } from "../../src/components/ui/card";
import { Text } from "../../src/components/ui/text";
import { DecisionConfirmation } from "../../src/features/shops/decision-confirmation";
import { LocationEvidence } from "../../src/features/shops/location-evidence";
import { History, Registration } from "../../src/features/shops/review-details";
import { useShopReview } from "../../src/hooks/queries/useShopReview";
import { useCursorPages } from "../../src/hooks/useCursorPages";

export default function ShopReviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!entityIdSchema.safeParse(id).success) return <Unavailable />;
  return <Review key={id} id={id} />;
}

function Unavailable() {
  return (
    <View className="flex-1 bg-canvas">
      <PageHeader title="Review shop" />
      <Text className="p-4 self-center" role="alert">
        This shop is unavailable.
      </Text>
    </View>
  );
}

type Confirmation = { action: "approve" | "reject"; version: number };

function Review({ id }: { id: string }) {
  const insets = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= 768;
  const pages = useCursorPages();
  const { review, decision, conflict, denied, online } = useShopReview(
    id,
    pages.cursor,
  );
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  if (denied) return <Unavailable />;

  const { data, isFetching, error, refetch } = review;
  const shop = data?.shop;
  const refresh = () => (pages.cursor ? pages.reset() : void refetch());
  const changed = confirmation && confirmation.version !== shop?.version;
  const stale =
    (decision.isSuccess || conflict) &&
    decision.variables?.expectedVersion === shop?.version;
  const superseded =
    decision.isSuccess &&
    shop &&
    shop.version > decision.variables.expectedVersion + 1;
  const pending =
    shop?.approvalStatus === "pending_approval" && !shop.archivedAt;
  const disabled = !online || !!error || isFetching || decision.isPending;
  const begin = (action: Confirmation["action"]) => {
    if (!shop || disabled) return;
    decision.reset();
    setConfirmation({ action, version: shop.version });
  };
  const close = () => setConfirmation(null);

  const confirm = (reason: string) => {
    if (!confirmation || disabled || changed) return;
    const expectedVersion = confirmation.version;
    decision.mutate(
      confirmation.action === "approve"
        ? { action: "approve", expectedVersion }
        : { action: "reject", expectedVersion, reason },
      {
        onSuccess: () => {
          close();
          pages.reset();
        },
      },
    );
  };

  const location = shop && (
    <LocationEvidence location={shop.referenceLocation} />
  );
  const history = data && (
    <Card className="gap-4">
      <History entries={data.history} />
      <PageControls pages={pages} pagination={data.pagination} />
    </Card>
  );

  const confirming = confirmation && shop && !conflict && !changed;
  const feedback = !online ? (
    <Text role="alert">
      {data && !stale
        ? "You’re offline. Showing saved details. Reconnect to review this shop."
        : "Reconnect to load the latest shop details."}
    </Text>
  ) : error || (stale && !isFetching) ? (
    <LoadError
      message={
        confirming
          ? "Couldn’t refresh the shop status. Retry checks the status without submitting a decision."
          : data && !stale
            ? "Couldn’t refresh. Showing saved details."
            : "Couldn’t load the latest shop details."
      }
      onRetry={refetch}
      retrying={isFetching}
    />
  ) : confirming && isFetching ? (
    <Text role="status">Checking shop status…</Text>
  ) : null;

  return (
    <View className="flex-1 bg-canvas">
      <PageHeader
        title="Review shop"
        refreshing={isFetching}
        onRefresh={online ? refresh : undefined}
      />
      <ScrollView
        className="flex-1"
        key={`${pages.cursor}-${decision.isSuccess || !!changed || conflict}`}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
      >
        <View className="w-full max-w-4xl self-center p-4 gap-4">
          {decision.isSuccess && (
            <Text
              role="status"
              accessibilityLiveRegion="polite"
              variant="label-medium"
              color="midnight"
            >
              {superseded
                ? "Decision recorded. The shop has since changed."
                : decision.variables.action === "approve"
                  ? "Shop approved."
                  : "Shop rejected."}
            </Text>
          )}
          {(conflict || (changed && !decision.isPending)) && (
            <Text role="alert">
              This shop changed. Check the latest details before deciding.
            </Text>
          )}
          {!confirming && feedback}
          {online && isFetching && (review.isPending || stale) ? (
            <View
              accessible
              accessibilityLabel="Loading shop review"
              className="gap-3"
            >
              <View className="bg-stone-border h-48 rounded-10" />
              <View className="bg-stone-border h-64 rounded-10" />
            </View>
          ) : null}
          {data && shop && !stale && (
            <View className={wide ? "flex-row gap-4" : "gap-4"}>
              <View className={wide ? "flex-1 gap-4" : "gap-4"}>
                <Registration review={data} />
                {wide ? history : location}
              </View>
              <View className={wide ? "flex-1" : undefined}>
                {wide ? location : history}
              </View>
            </View>
          )}
          {!data && (!online || error) && <PageControls pages={pages} />}
        </View>
      </ScrollView>
      {pending && !stale && (
        <View
          className="border-t border-stone-border bg-surface"
          style={{ paddingBottom: insets.bottom }}
        >
          <View className="w-full self-center max-w-4xl px-4 py-3 flex-row gap-3">
            <Button
              variant="secondary"
              className="flex-1 px-2"
              disabled={disabled}
              onPress={() => begin("reject")}
            >
              Reject
            </Button>
            <Button
              className="flex-1 px-2"
              disabled={disabled}
              onPress={() => begin("approve")}
            >
              Approve
            </Button>
          </View>
        </View>
      )}
      {confirming && (
        <DecisionConfirmation
          name={shop.name}
          rejecting={confirmation.action === "reject"}
          pending={decision.isPending}
          disabled={disabled}
          feedback={
            feedback ??
            (decision.error && (
              <Text role="alert">{decision.error.message}</Text>
            ))
          }
          onCancel={close}
          onConfirm={confirm}
        />
      )}
    </View>
  );
}
