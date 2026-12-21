import { ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  entityIdSchema,
  hasPermission,
  type fieldVisitSessionSchema,
  type User,
  type z,
} from "@sales-app/shared";
import { PageHeader } from "../../../src/components/layout/page-header";
import { RouteGuard } from "../../../src/components/layout/route-guard";
import { LoadError } from "../../../src/components/shared/LoadError";
import { WizardExitGuard } from "../../../src/components/shared/wizard-exit-guard";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { Text } from "../../../src/components/ui/text";
import {
  holdLabels,
  orderReference,
  rejectedVisitOrderOutcome,
} from "../../../src/features/orders/order-labels";
import {
  evidenceLabels,
  photoReasons,
  reviewLabels,
  sessionLabels,
} from "../../../src/features/visits/visit-labels";
import {
  finished,
  useFieldVisit,
} from "../../../src/hooks/queries/useFieldVisits";
import { formatTimestamp } from "../../../src/lib/format";

function Unavailable() {
  return (
    <View className="flex-1 bg-canvas">
      <PageHeader title="Visit details" />
      <Text role="alert" className="p-4">
        This visit is unavailable.
      </Text>
    </View>
  );
}

export default function FieldVisitScreen() {
  const { visitId } = useLocalSearchParams<{ visitId: string }>();
  return (
    <RouteGuard permission="visits:complete">
      {(user) =>
        entityIdSchema.safeParse(visitId).success ? (
          <Session
            key={user.tenantId + user.id + visitId}
            user={user}
            id={visitId}
          />
        ) : (
          <Unavailable />
        )
      }
    </RouteGuard>
  );
}

function close() {
  if (router.canGoBack()) router.back();
  else router.replace("/(salesman)/field/visits");
}

function Session({ user, id }: { user: User; id: string }) {
  const insets = useSafeAreaInsets();
  const { detail, online, focused, busy, uncertain, finish, denied, error } =
    useFieldVisit(user, id);
  const { data, isFetching, refetch } = detail;
  const visit = data?.visit;
  if (denied) return <Unavailable />;
  const current = online && focused && !isFetching && !detail.error;
  const done = visit && finished(visit);
  return (
    <View className="flex-1 bg-canvas">
      <PageHeader
        title={done ? "Visit receipt" : "Visit details"}
        refreshing={isFetching}
        onRefresh={online && !busy ? refetch : undefined}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
      >
        <View className="w-full max-w-2xl self-center gap-4 p-4">
          {!online ? (
            <Text role="alert">
              {visit
                ? "You’re offline. Reconnect to check the latest visit status."
                : "Reconnect to load this visit."}
            </Text>
          ) : detail.error ? (
            <LoadError
              message={
                visit
                  ? "Couldn’t refresh. Showing saved visit details."
                  : "Couldn’t load this visit."
              }
              retrying={isFetching}
              onRetry={refetch}
            />
          ) : !visit ? (
            <View
              accessible
              accessibilityLabel="Loading visit details"
              className="h-28 rounded-10 bg-stone-border"
            />
          ) : null}
          {visit && (
            <>
              <Text variant="display" color="midnight" role="heading">
                {visit.shopName}
              </Text>
              <Summary
                {...data}
                current={current}
                onOrder={
                  hasPermission(user.role, "orders:read")
                    ? (orderId) =>
                        router.push({
                          pathname: "/field/orders/[id]",
                          params: { id: orderId },
                        })
                    : undefined
                }
              />
              {!done && (
                <>
                  {!busy && uncertain ? (
                    <Text role="alert">
                      Couldn’t confirm completion. We’ll check the latest status
                      before retrying.
                    </Text>
                  ) : error instanceof Error ? (
                    <Text role="alert">{error.message}</Text>
                  ) : null}
                  {data.shopAvailable &&
                    hasPermission(user.role, "orders:submit") &&
                    !uncertain && (
                      <Button
                        disabled={!current || busy}
                        onPress={() =>
                          router.push({
                            pathname: "/field/orders/new",
                            params: { visitId: visit.id },
                          })
                        }
                      >
                        Finish with Order
                      </Button>
                    )}
                  <Button
                    variant="secondary"
                    loading={busy}
                    disabled={!current}
                    onPress={finish}
                  >
                    {uncertain && !busy
                      ? "Check and retry finish"
                      : "Finish without Order"}
                  </Button>
                  {(busy || uncertain) && (
                    <WizardExitGuard
                      pending={busy}
                      message="Your visit may have finished. Stay here to check its status safely."
                      onClose={close}
                    />
                  )}
                </>
              )}
              {!data.shopAvailable ? (
                <Text>
                  This shop is no longer available for visits or orders.
                </Text>
              ) : (
                hasPermission(user.role, "shops:read") &&
                (done || !uncertain) && (
                  <Button
                    variant="secondary"
                    disabled={!current || busy}
                    onPress={() =>
                      router.push({
                        pathname: "/field/shops/[shopId]",
                        params: { shopId: visit.shopId },
                      })
                    }
                  >
                    View shop
                  </Button>
                )
              )}
              {done && <Button onPress={close}>Done</Button>}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function Summary({
  visit,
  order,
  current,
  onOrder,
}: z.output<typeof fieldVisitSessionSchema> & {
  current: boolean;
  onOrder?: (id: string) => void;
}) {
  const active = visit.sessionStatus === "active";
  const done = finished(visit);
  const review = visit.reviewStatus === "review_required";
  return (
    <>
      <Card className="gap-2">
        <Text
          variant="heading-sm"
          color="midnight"
          role="heading"
          accessibilityLiveRegion="polite"
        >
          {done
            ? reviewLabels[visit.reviewStatus]
            : active
              ? "Visit in progress"
              : sessionLabels[visit.sessionStatus]}
        </Text>
        <Text>Started {formatTimestamp(visit.startedAt)}</Text>
        {visit.endedAt && (
          <Text>
            {sessionLabels[visit.sessionStatus]}{" "}
            {formatTimestamp(visit.endedAt)}
          </Text>
        )}
        {visit.lateCompletedAt && (
          <Text>
            Late completion received {formatTimestamp(visit.lateCompletedAt)}.
            The session stayed closed.
          </Text>
        )}
        {visit.resolvedAt && (
          <Text>
            {visit.reviewStatus === "auto_verified"
              ? "Verified"
              : "Reviewed by Admin"}{" "}
            {formatTimestamp(visit.resolvedAt)}
          </Text>
        )}
        {done ? (
          <>
            {review && <Text>The Admin will review your visit.</Text>}
            {visit.reviewStatus === "admin_rejected" && (
              <Text>
                If you visit again, start a new visit. This decision stays in
                your history.
              </Text>
            )}
            {!visit.orderId && <Text>Finished without an Order</Text>}
          </>
        ) : active ? (
          <>
            <Text variant="label-medium" color="midnight">
              Ends {formatTimestamp(visit.expiresAt)} · {visit.timeoutMinutes}{" "}
              min
            </Text>
            <Text>
              {review
                ? "The Admin will need to review this visit after you finish."
                : "Finish before the deadline for automatic verification."}
            </Text>
          </>
        ) : (
          <Text>
            {visit.sessionStatus === "force_closed"
              ? "The Admin closed this session."
              : "This session timed out."}{" "}
            You can still finish. Late completion goes to the Admin for review
            and won’t reopen the session.
          </Text>
        )}
      </Card>
      {order && visit.orderId && (
        <Card className="gap-2">
          <Text variant="heading-sm" color="midnight" role="heading">
            Linked order {orderReference(visit.orderId)}
          </Text>
          {visit.reviewStatus === "admin_rejected" ? (
            <Text>{rejectedVisitOrderOutcome(order)}</Text>
          ) : order.cancelledAt ? (
            <Text>Cancelled {formatTimestamp(order.cancelledAt)}</Text>
          ) : order.activeHolds.includes("visit_review") ? (
            <Text>The order is on hold for Admin review of this visit.</Text>
          ) : order.activeHolds.length === 0 ? (
            <Text>No active holds</Text>
          ) : null}
          {order.activeHolds.includes("cancellation") &&
            (visit.reviewStatus !== "admin_rejected" ||
              order.activeHolds.includes("order_review")) && (
              <Text>{holdLabels.cancellation} hold</Text>
            )}
          {onOrder && (
            <Button
              variant="secondary"
              disabled={!current}
              onPress={() => onOrder(visit.orderId!)}
            >
              View order
            </Button>
          )}
        </Card>
      )}
      <View className="gap-2">
        <Text variant="heading-sm" color="midnight" role="heading">
          Visit evidence
        </Text>
        <Text>
          {visit.readingCount} of 2 GPS readings ·{" "}
          {visit.hadLivePhoto
            ? "Live camera photo"
            : visit.missingPhotoReason
              ? photoReasons[visit.missingPhotoReason]
              : "No photo"}
        </Text>
        {visit.failureReasons.map((reason) => (
          <Text key={reason} color="charcoal">
            {evidenceLabels[reason]}
          </Text>
        ))}
        {visit.notes && (
          <>
            <Text variant="label-medium" color="midnight">
              Visit notes
            </Text>
            <Text>{visit.notes}</Text>
          </>
        )}
      </View>
    </>
  );
}
