import { useEffect, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import type { Salesman, TeamQuery } from "@sales-app/shared";
import { Text } from "../../../src/components/ui/text";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { AccessDenied } from "../../../src/components/layout/route-guard";
import { LoadError } from "../../../src/components/shared/LoadError";
import { PageControls } from "../../../src/components/shared/PageControls";
import {
  useCursorPages,
  useListSearch,
} from "../../../src/hooks/useCursorPages";
import { AddSalesman } from "../../../src/features/team/add-salesman";
import {
  InvitationReceipt,
  Invitations,
  type InvitationLink,
} from "../../../src/features/team/invitation";
import {
  SalesmanFilters,
  SalesmanRow,
} from "../../../src/features/team/salesman";
import { useEmployees } from "../../../src/hooks/queries/useEmployees";
import { useOnline } from "../../../src/hooks/useOnline";
import { useAuthStore } from "../../../src/stores/authStore";
import { ApiError } from "../../../src/lib/apiClient";

type Panel = "members" | "invitations" | "add";

export default function TeamScreen() {
  const online = useOnline();
  const admin = useAuthStore((state) => state.user);
  const list = useRef<FlatList<Salesman>>(null);
  const pages = useCursorPages();
  const { input, setInput, search } = useListSearch(pages.reset);
  const [status, setStatus] = useState<TeamQuery["status"]>();
  const [panel, setPanel] = useState<Panel>("members");
  const [issued, setIssued] = useState<InvitationLink>();
  const { data, isPending, isFetching, error, refetch } = useEmployees({
    ...pages.position,
    search: search || undefined,
    status,
  });

  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [pages.cursor, panel, issued]);

  function show(next: Panel) {
    setPanel(next);
    setIssued(undefined);
  }

  // Hold the link above both invitation sections. A successful resend moves
  // an expired row to Pending, unmounting the control that requested it.
  function onInvite(link: InvitationLink) {
    show("invitations");
    setIssued(link);
  }

  if (error instanceof ApiError && error.status === 403)
    return <AccessDenied />;
  const disabled = !online || isFetching || !!error;
  const showResults =
    data &&
    (data.salesmen.length > 0 || (!disabled && input.trim() === search));
  const full = data?.remainingSeats === 0;
  const members = panel === "members";

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-canvas"
      behavior={process.env.EXPO_OS === "ios" ? "padding" : "height"}
    >
      <View className="flex-1 w-full max-w-3xl self-center">
        <FlatList
          ref={list}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingBottom: 16,
          }}
          data={members ? data?.salesmen : []}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={
            <View className="gap-3 py-4">
              {members && (
                <View className="flex-row items-center gap-2 rounded-10 border border-stone-border bg-surface px-4 py-3">
                  <Ionicons name="shield-checkmark-outline" size={22} />
                  <View className="flex-1 min-w-0">
                    <View className="flex-row flex-wrap justify-between gap-1">
                      <Text variant="caption" role="heading">
                        Administrator
                      </Text>
                      <Text variant="caption">Read only</Text>
                    </View>
                    <Text variant="label-medium" color="charcoal">
                      {admin?.username}
                    </Text>
                    <Text variant="caption">{admin?.email}</Text>
                  </View>
                </View>
              )}
              <View className="flex-row items-center gap-2 justify-between">
                <View className="flex-1 gap-1">
                  <Text role="heading" variant="heading-sm" color="midnight">
                    {members
                      ? "Salesmen"
                      : panel === "add"
                        ? "New Salesman"
                        : "Invitations"}
                  </Text>
                  {data && (
                    <Text variant="caption">
                      {data.remainingSeats} of {data.maxSalesmen} seats
                      available
                    </Text>
                  )}
                </View>
                <Button
                  variant="secondary"
                  className="w-[48px] px-0 bg-transparent"
                  accessibilityLabel="Refresh team"
                  loading={isFetching}
                  disabled={!online}
                  onPress={() => void refetch()}
                >
                  {!isFetching && <Ionicons name="refresh-outline" size={22} />}
                </Button>
              </View>
              {!online ? (
                <Text role="alert">
                  {data
                    ? "Offline. Reconnect to manage the team."
                    : "Reconnect to load the team."}
                </Text>
              ) : error ? (
                <LoadError
                  message={
                    data
                      ? "Couldn’t refresh the team. Showing saved details."
                      : error.message
                  }
                  onRetry={refetch}
                  retrying={isFetching}
                />
              ) : null}
              {panel === "add" ? (
                <AddSalesman
                  full={full}
                  disabled={disabled}
                  onInvite={onInvite}
                  onClose={() => show("members")}
                />
              ) : issued ? (
                <InvitationReceipt
                  link={issued}
                  current={
                    !!data?.invitations.some(
                      (invite) =>
                        invite.id === issued.id &&
                        invite.expiresAt === issued.expiresAt,
                    )
                  }
                  checking={isFetching}
                  unavailable={!online || !!error}
                  onDone={() => show("invitations")}
                />
              ) : (
                <>
                  <View className="flex-row flex-wrap gap-2">
                    <Button
                      className="grow px-3"
                      disabled={disabled || full || !data}
                      onPress={() => show("add")}
                    >
                      Add Salesman
                    </Button>
                    <Button
                      className="grow px-3"
                      variant="secondary"
                      onPress={() => show(members ? "invitations" : "members")}
                    >
                      {members
                        ? `Invitations${data ? ` (${data.invitations.length})` : ""}`
                        : "View Salesmen"}
                    </Button>
                  </View>
                  {full && (
                    <Text>
                      Your plan is full. Deactivate a Salesman or revoke a
                      pending invitation to free a seat.
                    </Text>
                  )}
                  {members ? (
                    <SalesmanFilters
                      data={showResults ? data : undefined}
                      input={input}
                      setInput={setInput}
                      status={status}
                      onStatus={(key) => {
                        pages.reset();
                        setStatus(key);
                      }}
                    />
                  ) : (
                    data && (
                      <Invitations
                        team={data}
                        disabled={disabled}
                        onInvite={onInvite}
                      />
                    )
                  )}
                </>
              )}
            </View>
          }
          renderItem={({ item }) => (
            <SalesmanRow
              member={item}
              onPress={() =>
                router.push({
                  pathname: "/(admin)/team/[id]",
                  params: { id: item.id },
                })
              }
            />
          )}
          ListEmptyComponent={
            isPending && online ? (
              <View
                accessible
                accessibilityLabel="Loading team"
                className="gap-2"
              >
                <View className="h-24 rounded-10 bg-stone-border" />
                <View className="h-24 rounded-10 bg-stone-border" />
              </View>
            ) : members && showResults ? (
              <Card>
                <Text>
                  {pages.cursor
                    ? "No more Salesmen. Go back to the previous page."
                    : search || status
                      ? "No matching Salesmen. Try another username or filter."
                      : "No Salesmen have joined yet."}
                </Text>
              </Card>
            ) : null
          }
          ListFooterComponent={
            members && (data || error || !online) ? (
              <PageControls pagination={data?.pagination} pages={pages} />
            ) : null
          }
        />
      </View>
    </KeyboardAvoidingView>
  );
}
