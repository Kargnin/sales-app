import { useEffect, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  entityIdSchema,
  hasPermission,
  type User,
  type VisitEvidenceCapture,
} from "@sales-app/shared";
import { PageHeader } from "../../../src/components/layout/page-header";
import {
  AccessDenied,
  RouteGuard,
} from "../../../src/components/layout/route-guard";
import { FormInput } from "../../../src/components/shared/FormInput";
import { LoadError } from "../../../src/components/shared/LoadError";
import { WizardExitGuard } from "../../../src/components/shared/wizard-exit-guard";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { Text } from "../../../src/components/ui/text";
import { VisitCapture } from "../../../src/features/visits/visit-capture";
import { sessionLabels } from "../../../src/features/visits/visit-labels";
import { useFieldShop } from "../../../src/hooks/queries/useFieldShop";
import {
  useFieldSessions,
  useStartVisit,
} from "../../../src/hooks/queries/useFieldVisits";
import { ApiError } from "../../../src/lib/apiClient";
import { formatTimestamp } from "../../../src/lib/format";

export default function StartVisitScreen() {
  const { shopId } = useLocalSearchParams<{ shopId: string }>();
  return (
    <RouteGuard permission="visits:start">
      {(user) => {
        if (
          !hasPermission(user.role, "shops:read") ||
          !hasPermission(user.role, "visits:complete")
        )
          return <AccessDenied />;
        if (Platform.OS === "web" || !entityIdSchema.safeParse(shopId).success)
          return (
            <View className="flex-1 bg-canvas">
              <PageHeader title="Start visit" />
              <Text className="p-4" role="alert">
                {Platform.OS === "web"
                  ? "Open the mobile app to capture visit evidence."
                  : "This shop is unavailable."}
              </Text>
            </View>
          );
        return (
          <CheckIn
            key={user.tenantId + user.id + shopId}
            user={user}
            shopId={shopId}
          />
        );
      }}
    </RouteGuard>
  );
}

const openVisit = (visitId: string) =>
  router.replace({
    pathname: "/field/visits/[visitId]",
    params: { visitId },
  });

function CheckIn({ user, shopId }: { user: User; shopId: string }) {
  const insets = useSafeAreaInsets();
  const { detail, denied, focused, online } = useFieldShop(shopId, false);
  const sessions = useFieldSessions({ shopId, limit: 1 });
  const { list } = sessions;
  const action = useStartVisit(user, shopId);
  const [evidence, setEvidence] = useState<VisitEvidenceCapture | null>(null);
  const [notes, setNotes] = useState("");
  const { visitId, busy, uncertain } = action;
  useEffect(() => {
    if (visitId && focused) openVisit(visitId);
  }, [visitId, focused]);
  const { refetch: refreshShop } = detail;
  const { refetch: refreshSessions } = list;
  useEffect(() => {
    if (action.error instanceof ApiError && action.error.status === 409) {
      void refreshSessions();
      void refreshShop();
    }
  }, [action.error, refreshSessions, refreshShop]);

  const refresh = () => {
    void refreshShop();
    void refreshSessions();
  };
  const unavailable = denied || sessions.denied || action.denied;
  const checking = detail.isFetching || list.isFetching;
  const failed = detail.error || list.error;
  const shop = detail.data;
  const own = list.data?.sessions[0];
  const visitor = list.data?.visitor;
  const occupied = !!visitor || own?.sessionStatus === "active";
  const current =
    online && focused && !checking && !failed && !!shop && !!list.data;
  const locked = busy || uncertain || !!visitId;
  const disabled = locked || !current || occupied;

  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1 bg-canvas">
      <PageHeader
        title="Start visit"
        refreshing={checking}
        onRefresh={!unavailable && online && !locked ? refresh : undefined}
      />
      {unavailable ? (
        <Text role="alert" className="p-4">
          This shop is unavailable for visits.
        </Text>
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
        >
          <View className="w-full max-w-2xl self-center gap-4 p-4">
            {!online ? (
              <Text role="alert">
                You’re offline. Reconnect to check this shop and start a visit.
              </Text>
            ) : failed && !locked ? (
              <LoadError
                message="Couldn’t check visit availability."
                onRetry={refresh}
                retrying={checking}
              />
            ) : !shop || !list.data ? (
              <View
                accessible
                accessibilityLabel="Checking visit availability"
                className="h-28 rounded-10 bg-stone-border"
              />
            ) : null}
            {shop && (
              <View className="gap-1">
                <Text variant="display" color="midnight" role="heading">
                  {shop.name}
                </Text>
                {shop.addressLine && <Text>{shop.addressLine}</Text>}
              </View>
            )}
            {current && !locked && visitor && (
              <Card className="gap-2">
                <Text variant="heading-sm" color="midnight" role="heading">
                  {visitor.salesmanName} is visiting this shop
                </Text>
                <Text>
                  Session ends {formatTimestamp(visitor.expiresAt)}. Refresh to
                  check if the shop is free.
                </Text>
              </Card>
            )}
            {current && !locked && own && (
              <Card className="gap-2">
                <Text variant="heading-sm" color="midnight" role="heading">
                  {own.sessionStatus === "active"
                    ? "You’re already visiting this shop"
                    : "Unfinished visit · " + sessionLabels[own.sessionStatus]}
                </Text>
                <Text>Started {formatTimestamp(own.startedAt)}</Text>
                <Button
                  variant={
                    own.sessionStatus === "active" ? "primary" : "secondary"
                  }
                  onPress={() => openVisit(own.id)}
                >
                  {own.sessionStatus === "active"
                    ? "Resume visit"
                    : "View earlier visit"}
                </Button>
              </Card>
            )}
            {shop && list.data && (!occupied || locked || !!evidence) && (
              <>
                <VisitCapture
                  key={shopId}
                  shopId={shopId}
                  disabled={disabled}
                  onChange={setEvidence}
                />
                <FormInput
                  label="Visit notes (optional)"
                  multiline
                  maxLength={1000}
                  value={notes}
                  onChangeText={setNotes}
                  editable={!locked}
                />
                {!busy && uncertain ? (
                  <Text role="alert">
                    Couldn’t confirm the start. We’ll check for your visit
                    before retrying the same details.
                  </Text>
                ) : action.error instanceof Error && !occupied ? (
                  <Text role="alert">{action.error.message}</Text>
                ) : null}
                <Button
                  disabled={
                    !evidence || (uncertain ? !online || !focused : disabled)
                  }
                  loading={busy}
                  onPress={() => {
                    if (!evidence) return;
                    Keyboard.dismiss();
                    void action.start({
                      ...evidence,
                      shopId,
                      ...(notes.trim() && { notes: notes.trim() }),
                    });
                  }}
                >
                  {uncertain && !busy ? "Check and retry start" : "Check in"}
                </Button>
              </>
            )}
            {(busy || uncertain) && (
              <WizardExitGuard
                pending={busy}
                message="Your visit may have started. Stay here to check it safely. If you leave, check Visits before starting again."
                onClose={() =>
                  router.canGoBack()
                    ? router.back()
                    : router.replace("/(salesman)/field")
                }
              />
            )}
          </View>
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}
