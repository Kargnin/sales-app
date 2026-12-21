import { useState } from "react";
import { FlatList, Keyboard, Pressable, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import type { FieldVisitListItem, VisitListItem } from "@sales-app/shared";
import { TabHeader } from "../../../src/components/layout/tab-header";
import { AccessDenied } from "../../../src/components/layout/route-guard";
import { ListToolbar } from "../../../src/components/shared/FilterToolbar";
import { LoadError } from "../../../src/components/shared/LoadError";
import { PageControls } from "../../../src/components/shared/PageControls";
import { Button } from "../../../src/components/ui/button";
import { Text } from "../../../src/components/ui/text";
import { InboxBell } from "../../../src/features/notifications/notification-bell";
import {
  HistoryShortcuts,
  VerificationFilter,
  dateRange,
  type VisitFilters,
} from "../../../src/features/visits/visit-filters";
import {
  reviewLabels,
  sessionLabels,
} from "../../../src/features/visits/visit-labels";
import {
  finished,
  useFieldSessions,
  useFieldVisitHistory,
} from "../../../src/hooks/queries/useFieldVisits";
import {
  useCursorPages,
  useListSearch,
} from "../../../src/hooks/useCursorPages";
import { formatTimestamp } from "../../../src/lib/format";
import { useUIStore } from "../../../src/stores/uiStore";

type Row = FieldVisitListItem | VisitListItem;

function FieldVisitRow({ visit }: { visit: Row }) {
  const started = formatTimestamp(visit.startedAt);
  const status = sessionLabels[visit.sessionStatus];
  const done = "reviewStatus" in visit && finished(visit);
  const outcome = done
    ? (visit.lateCompletedAt ? status + " · Late completion · " : "") +
      reviewLabels[visit.reviewStatus]
    : visit.sessionStatus === "active"
      ? "Resume visit · Ends " + formatTimestamp(visit.expiresAt)
      : status + " · Submit late completion";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`View visit at ${visit.shopName}, started ${started}, ${outcome}`}
      onPress={() =>
        router.push({
          pathname: "/field/visits/[visitId]",
          params: { visitId: visit.id },
        })
      }
      className="flex-row items-center gap-3 rounded-10 border border-stone-border bg-surface p-4 active:bg-surface-recessed"
    >
      <View className="flex-1 min-w-0 gap-1">
        <Text variant="heading-sm" color="midnight">
          {visit.shopName}
        </Text>
        <Text>Started {started}</Text>
        <Text
          variant="label-medium"
          color={
            !done || visit.reviewStatus === "admin_rejected"
              ? "ember"
              : "midnight"
          }
        >
          {outcome}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} />
    </Pressable>
  );
}

export default function FieldVisits() {
  const version = useUIStore((state) => state.visitListVersion);
  return <VisitList key={version} />;
}

function VisitList() {
  const { view } = useLocalSearchParams<{ view?: string }>();
  const history = view === "history";
  const pages = useCursorPages();
  const { input, setInput, search } = useListSearch(pages.reset);
  const searching = history && input.trim() !== search;
  const [filters, setFilters] = useState<VisitFilters>({});
  const { period, status } = filters;
  const filtered = !!(period || status);
  const options = {
    filters,
    onChange(next: VisitFilters) {
      pages.reset();
      setFilters(next);
    },
  };
  const unfinished = useFieldSessions(pages.position, !history);
  const all = useFieldVisitHistory(
    {
      ...pages.position,
      ...dateRange(period),
      search: search || undefined,
      ...(status && status !== "review" && { reviewStatus: status }),
    },
    history && !searching,
  );
  const { list, online, focused, denied } = history ? all : unfinished;
  if (!focused) return null;
  if (denied) return <AccessDenied />;
  const { isFetching, error, refetch } = list;
  const data = searching ? undefined : list.data;
  const rows = data && ("visits" in data ? data.visits : data.sessions);
  const refresh = () => (pages.cursor ? pages.reset() : void refetch());
  const noMatches = history && (search || filtered);

  return (
    <View className="flex-1 bg-canvas">
      <TabHeader
        title="Visits"
        subtitle={history ? "My visit history" : "Unfinished visits"}
      >
        <Button
          variant="secondary"
          className="w-[48px] px-0 bg-transparent active:bg-stone-border"
          accessibilityLabel="Refresh visits"
          disabled={!online || searching}
          loading={online && isFetching}
          onPress={refresh}
        >
          {!(online && isFetching) && (
            <Ionicons name="refresh-outline" size={22} />
          )}
        </Button>
        <InboxBell />
      </TabHeader>
      <View className="flex-1 w-full max-w-2xl self-center">
        <View className="flex-row gap-2 px-4 pt-3">
          {["Unfinished", "History"].map((label, index) => {
            const selected = history === (index === 1);
            return (
              <Button
                key={label}
                className="flex-1 px-1 py-2"
                variant={selected ? "primary" : "secondary"}
                accessibilityState={{ selected }}
                onPress={() => {
                  if (selected) return;
                  Keyboard.dismiss();
                  pages.reset();
                  router.setParams({ view: history ? undefined : "history" });
                }}
              >
                {label}
              </Button>
            );
          })}
        </View>
        {history && (
          <ListToolbar
            searchPlaceholder="Search by shop name"
            searchMaxLength={160}
            search={input}
            onSearchChange={setInput}
            active={filtered}
            filterLabel="Filter visits"
            filters={<VerificationFilter {...options} />}
          />
        )}
        <FlatList<Row>
          key={JSON.stringify([history, search, status, period, pages.cursor])}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: 16,
            paddingTop: history ? 0 : 16,
            gap: 12,
          }}
          contentInsetAdjustmentBehavior="automatic"
          refreshing={online && list.isRefetching}
          onRefresh={online && !searching ? refresh : undefined}
          data={rows}
          keyExtractor={(visit) => visit.id}
          ListHeaderComponent={
            <View className="gap-3">
              {history && <HistoryShortcuts {...options} />}
              {history && data && !!rows?.length && (
                <Text accessibilityLiveRegion="polite">
                  {data.pagination.totalCount}{" "}
                  {data.pagination.totalCount === 1 ? "visit" : "visits"}
                </Text>
              )}
              {!online ? (
                <Text role="alert">
                  {rows?.length
                    ? "You’re offline. Showing saved visits."
                    : "Reconnect to load visits."}
                </Text>
              ) : error && !searching ? (
                <LoadError
                  message={
                    rows?.length
                      ? "Couldn’t refresh. Showing saved visits."
                      : "Couldn’t load visits."
                  }
                  onRetry={refetch}
                  retrying={isFetching}
                />
              ) : null}
            </View>
          }
          ListEmptyComponent={
            !online || (error && !searching) ? null : isFetching || !data ? (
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
                  {pages.cursor
                    ? "No more visits"
                    : noMatches
                      ? "No matching visits"
                      : history
                        ? "No visits recorded yet"
                        : "No unfinished visits"}
                </Text>
                {!pages.cursor &&
                  (noMatches ? (
                    <Button
                      variant="secondary"
                      onPress={() => {
                        setInput("");
                        options.onChange({});
                      }}
                    >
                      Clear search and filters
                    </Button>
                  ) : (
                    <>
                      <Text>Choose an available shop to start a visit.</Text>
                      <Button
                        onPress={() => router.navigate("/(salesman)/field")}
                      >
                        Find a shop
                      </Button>
                    </>
                  ))}
              </View>
            )
          }
          renderItem={({ item }) => <FieldVisitRow visit={item} />}
          ListFooterComponent={
            <PageControls pages={pages} pagination={data?.pagination} />
          }
        />
      </View>
    </View>
  );
}
