import { useState } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Clipboard,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Text } from "../../../src/components/ui/text";
import { Button } from "../../../src/components/ui/button";
import { apiClient } from "../../../src/lib/apiClient";
import { createURL } from "expo-linking";
import { inviteResponseSchema } from "@sales-app/shared";
import { PageControls } from "../../../src/components/shared/PageControls";
import { useEmployees } from "../../../src/hooks/queries/useEmployees";

export default function TeamScreen() {
  const [page, setPage] = useState(1);
  const { data, isPending, error, refetch } = useEmployees(page);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleGenerateInvite = async () => {
    setInviteError(null);
    setIsGenerating(true);
    try {
      const { inviteToken } = await apiClient(
        "/api/users/generate-invite",
        inviteResponseSchema,
        { method: "POST" },
      );
      setInviteLink(createURL(`/invite/${inviteToken}`));
      setCopied(false);
    } catch (error) {
      setInviteError(
        error instanceof Error
          ? error.message
          : "Couldn’t generate the invitation.",
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyLink = () => {
    if (inviteLink) {
      Clipboard.setString(inviteLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={{ flexGrow: 1, padding: 24, paddingBottom: 120 }}
      className="bg-canvas"
      showsVerticalScrollIndicator={false}
    >
      <View className="flex-col gap-6">
        {/* Header */}
        <View className="flex-row items-center justify-between">
          <View>
            <Text variant="heading" color="charcoal">
              Team Management
            </Text>
            <Text variant="caption" color="ash">
              Manage and invite your field representatives.
            </Text>
          </View>
          <View className="w-10 h-10 rounded-full bg-surface border border-stone-border items-center justify-center">
            <Ionicons name="people" size={20} color="#1c1b1b" />
          </View>
        </View>

        {/* Generate Invitation Card */}
        <View
          className="bg-surface border border-stone-border rounded-2xl p-6 gap-4"
          style={{
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.02,
            shadowRadius: 6,
            elevation: 2,
          }}
        >
          <View className="flex-row items-center gap-3">
            <View className="w-10 h-10 rounded-xl bg-ember-orange/10 border border-ember-orange/20 items-center justify-center">
              <Ionicons name="mail-open-outline" size={20} color="#ff3e00" />
            </View>
            <View className="flex-1">
              <Text variant="label-medium" color="charcoal">
                Invite Field Salesman
              </Text>
              <Text variant="caption" color="ash">
                Generate a link valid for 7 days.
              </Text>
            </View>
          </View>

          {inviteError && <Text accessibilityRole="alert">{inviteError}</Text>}
          {inviteLink ? (
            <View className="gap-3 mt-2">
              <View className="bg-surface-recessed border border-stone-border rounded-xl p-3 flex-row items-center justify-between">
                <Text
                  variant="caption"
                  color="charcoal"
                  className="flex-1 mr-4"
                  numberOfLines={1}
                  ellipsizeMode="middle"
                >
                  {inviteLink}
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Copy invitation link"
                  hitSlop={10}
                  onPress={handleCopyLink}
                  className={`px-3 py-1.5 rounded-lg flex-row items-center gap-1.5 ${
                    copied
                      ? "bg-success/15 border border-success/30"
                      : "bg-midnight"
                  }`}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={copied ? "checkmark" : "copy-outline"}
                    size={14}
                    color={copied ? "#00ca48" : "#ffffff"}
                  />
                  <Text
                    variant="caption"
                    color={copied ? "success" : "surface"}
                  >
                    {copied ? "Copied" : "Copy"}
                  </Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setInviteLink(null)}
                className="items-center py-1"
                activeOpacity={0.7}
              >
                <Text variant="caption" color="ash" className="underline">
                  Generate another invite link
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <Button
              variant="secondary"
              loading={isGenerating}
              onPress={handleGenerateInvite}
              className="mt-2"
              accessibilityRole="button"
              accessibilityLabel="Generate invitation link"
            >
              Generate Invite Link
            </Button>
          )}
        </View>

        {isPending && <ActivityIndicator accessibilityLabel="Loading team" />}
        {error && (
          <View className="gap-3">
            <Text accessibilityRole="alert">{error.message}</Text>
            <Button
              variant="secondary"
              accessibilityRole="button"
              onPress={() => refetch()}
            >
              Retry
            </Button>
          </View>
        )}
        {data && (
          <>
            <View className="gap-1">
              <Text variant="label-medium" color="charcoal">
                Administrator
              </Text>
              <Text>{data.admin.username}</Text>
            </View>
            <View className="gap-3">
              <Text variant="label-medium" color="charcoal">
                Salesmen ({data.pagination.totalCount})
              </Text>
              {data.salesmen.length === 0 && (
                <Text>No Salesmen have joined yet.</Text>
              )}
              {data.salesmen.map((member) => (
                <View
                  key={member.id}
                  className="bg-surface border border-stone-border rounded-xl p-4 flex-row items-center gap-2"
                >
                  <Text
                    variant="label-medium"
                    color="charcoal"
                    className="flex-1"
                  >
                    {member.username}
                  </Text>
                  <Text>
                    {member.status === "active" ? "Active" : "Inactive"}
                  </Text>
                </View>
              ))}
              <PageControls
                pagination={data.pagination}
                onPageChange={setPage}
              />
            </View>
          </>
        )}
      </View>
    </ScrollView>
  );
}
