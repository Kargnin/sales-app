import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "../../../src/components/ui/text";
import { Card } from "../../../src/components/ui/card";
import { LoadError } from "../../../src/components/shared/LoadError";
import { PageControls } from "../../../src/components/shared/PageControls";
import { AddSalesman } from "../../../src/features/team/add-salesman";
import {
  InvitationReceipt,
  PendingInvitation,
  type InvitationLink,
} from "../../../src/features/team/invitation";
import { useEmployees } from "../../../src/hooks/queries/useEmployees";

export default function TeamScreen() {
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState(1);
  const [issued, setIssued] = useState<InvitationLink>();
  const { data, isPending, error, refetch } = useEmployees(page);

  const invitations = data?.invitations.filter(
    (invitation) => invitation.id !== issued?.id,
  );

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-canvas"
      behavior={process.env.EXPO_OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 88 }}
      >
        <View className="w-full max-w-5xl self-center gap-6 p-4 md:flex-row md:p-6">
          <View className="gap-5 md:flex-1">
            {issued ? (
              <Card>
                <InvitationReceipt
                  link={issued}
                  onDone={() => setIssued(undefined)}
                />
              </Card>
            ) : (
              <AddSalesman onInvite={setIssued} />
            )}
            {invitations && invitations.length > 0 && (
              <View className="gap-3">
                <Text variant="heading-sm" color="charcoal" role="heading">
                  Pending invitations ({invitations.length})
                </Text>
                {invitations.map((invitation) => (
                  <PendingInvitation
                    key={invitation.id}
                    invitation={invitation}
                  />
                ))}
              </View>
            )}
          </View>
          <View className="gap-5 md:flex-1">
            {isPending && (
              <ActivityIndicator accessibilityLabel="Loading team" />
            )}
            {error && (
              <LoadError message={error.message} onRetry={() => refetch()} />
            )}
            {data && (
              <>
                <View className="gap-1">
                  <Text variant="heading-sm" color="charcoal" role="heading">
                    Administrator
                  </Text>
                  <Text>{data.admin.username}</Text>
                </View>
                <View className="gap-3">
                  <Text variant="heading-sm" color="charcoal" role="heading">
                    Salesmen ({data.pagination.totalCount})
                  </Text>
                  {data.salesmen.length === 0 && (
                    <Text>No Salesmen have joined yet.</Text>
                  )}
                  {data.salesmen.map((member) => {
                    const [status, indicator] =
                      member.status !== "active"
                        ? ["Inactive", "bg-ash"]
                        : member.pendingActivation
                          ? ["Awaiting first sign-in", "bg-warning"]
                          : ["Active", "bg-success"];
                    return (
                      <Card key={member.id} className="gap-1">
                        <Text variant="label-medium" color="charcoal">
                          {member.username}
                        </Text>
                        <Text>{member.email}</Text>
                        <View className="flex-row items-center gap-2">
                          <View
                            className={`w-2 h-2 rounded-full ${indicator}`}
                          />
                          <Text variant="caption">{status}</Text>
                        </View>
                      </Card>
                    );
                  })}
                  <PageControls
                    pagination={data.pagination}
                    onPageChange={setPage}
                  />
                </View>
              </>
            )}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
