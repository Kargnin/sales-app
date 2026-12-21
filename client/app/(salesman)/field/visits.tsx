import { FlatList, Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { TabHeader } from "../../../src/components/layout/tab-header";
import { AccessDenied } from "../../../src/components/layout/route-guard";
import { LoadError } from "../../../src/components/shared/LoadError";
import { PageControls } from "../../../src/components/shared/PageControls";
import { Button } from "../../../src/components/ui/button";
import { Text } from "../../../src/components/ui/text";
import { InboxBell } from "../../../src/features/notifications/notification-bell";
import { sessionLabels } from "../../../src/features/visits/visit-labels";
import { useFieldSessions } from "../../../src/hooks/queries/useFieldVisits";
import { useCursorPages } from "../../../src/hooks/useCursorPages";
import { formatTimestamp } from "../../../src/lib/format";

export default function FieldVisits() {
  const pages = useCursorPages();
  const { list, online, focused, denied } = useFieldSessions(pages.position);
  if (!focused) return null;
  if (denied) return <AccessDenied />;
  const { data, isFetching, error, refetch } = list;
  const rows = data?.sessions ?? [];
  const refresh = () => (pages.cursor ? pages.reset() : void refetch());
  return (
    <View className="flex-1 bg-canvas">
      <TabHeader title="Visits" subtitle="Unfinished visits">
        <Button
          variant="secondary"
          className="w-[48px] px-0 bg-transparent active:bg-stone-border"
          accessibilityLabel="Refresh visits"
          disabled={!online}
          loading={online && isFetching}
          onPress={refresh}
        >
          {!(online && isFetching) && (
            <Ionicons name="refresh-outline" size={22} />
          )}
        </Button>
        <InboxBell />
      </TabHeader>
      <FlatList
        key={pages.cursor}
        className="flex-1 w-full max-w-2xl self-center"
        contentContainerStyle={{ padding: 16, gap: 12 }}
        contentInsetAdjustmentBehavior="automatic"
        refreshing={online && list.isRefetching}
        onRefresh={online ? refresh : undefined}
        data={rows}
        keyExtractor={(visit) => visit.id}
        ListHeaderComponent={
          !online ? (
            <Text role="alert">
              {rows.length
                ? "You’re offline. Showing saved visits."
                : "Reconnect to check unfinished visits."}
            </Text>
          ) : error ? (
            <LoadError
              message={
                rows.length
                  ? "Couldn’t refresh. Showing saved visits."
                  : "Couldn’t load unfinished visits."
              }
              onRetry={refetch}
              retrying={isFetching}
            />
          ) : null
        }
        ListEmptyComponent={
          !online || error ? null : isFetching || !data ? (
            <View
              accessible
              accessibilityLabel="Loading visits"
              className="gap-3"
            >
              <View className="h-28 rounded-10 bg-stone-border" />
              <View className="h-28 rounded-10 bg-stone-border" />
            </View>
          ) : (
            <View className="gap-3">
              <Text variant="heading-sm" role="heading" color="midnight">
                {pages.cursor ? "No more visits" : "No unfinished visits"}
              </Text>
              {!pages.cursor && (
                <>
                  <Text>Choose an available shop to start a visit.</Text>
                  <Button onPress={() => router.navigate("/(salesman)/field")}>
                    Find a shop
                  </Button>
                </>
              )}
            </View>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push({
                pathname: "/field/visits/[visitId]",
                params: { visitId: item.id },
              })
            }
            className="flex-row items-center gap-3 rounded-10 border border-stone-border bg-surface p-4 active:bg-surface-recessed"
          >
            <View className="flex-1 gap-1">
              <Text variant="heading-sm" color="midnight">
                {item.shopName}
              </Text>
              <Text>Started {formatTimestamp(item.startedAt)}</Text>
              <Text
                color={item.sessionStatus === "active" ? "midnight" : "ember"}
                variant="label-medium"
              >
                {item.sessionStatus === "active"
                  ? "Resume visit · Ends " + formatTimestamp(item.expiresAt)
                  : sessionLabels[item.sessionStatus] +
                    " · Submit late completion"}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} />
          </Pressable>
        )}
        ListFooterComponent={
          <PageControls pages={pages} pagination={data?.pagination} />
        }
      />
    </View>
  );
}
