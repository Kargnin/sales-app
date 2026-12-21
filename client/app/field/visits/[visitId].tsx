import { ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  entityIdSchema,
  hasPermission,
  type FieldVisit,
  type User,
} from "@sales-app/shared";
import { PageHeader } from "../../../src/components/layout/page-header";
import { RouteGuard } from "../../../src/components/layout/route-guard";
import { LoadError } from "../../../src/components/shared/LoadError";
import { WizardExitGuard } from "../../../src/components/shared/wizard-exit-guard";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { Text } from "../../../src/components/ui/text";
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
              <Summary visit={visit} />
              {done ? (
                <>
                  {visit.orderId && hasPermission(user.role, "orders:read") && (
                    <Button
                      disabled={!current}
                      onPress={() =>
                        router.push({
                          pathname: "/field/orders/[id]",
                          params: { id: visit.orderId! },
                        })
                      }
                    >
                      View order
                    </Button>
                  )}
                  <Button onPress={close}>Done</Button>
                </>
              ) : (
                <>
                  {!busy && uncertain ? (
                    <Text role="alert">
                      Couldn’t confirm completion. We’ll check the latest status
                      before retrying.
                    </Text>
                  ) : error instanceof Error ? (
                    <Text role="alert">{error.message}</Text>
                  ) : null}
                  {hasPermission(user.role, "orders:submit") && !uncertain && (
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
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function Summary({ visit }: { visit: FieldVisit }) {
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
        {done ? (
          <>
            {visit.lateCompletedAt && (
              <Text>
                {sessionLabels[visit.sessionStatus]} · Late completion received{" "}
                {formatTimestamp(visit.lateCompletedAt)}. The session stayed
                closed.
              </Text>
            )}
            <Text>
              {visit.orderId ? "Order linked" : "Finished without an Order"}
            </Text>
            {review && (
              <Text>
                {visit.orderId
                  ? "The order is on hold for Admin review of this visit."
                  : "The Admin will review your visit."}
              </Text>
            )}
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
        <Text>Started {formatTimestamp(visit.startedAt)}</Text>
        {visit.endedAt && <Text>Ended {formatTimestamp(visit.endedAt)}</Text>}
      </Card>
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
