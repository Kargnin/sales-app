import { Pressable, TextInput, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Salesman, Team, TeamQuery } from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { useThemeColor } from "../../components/ui/use-theme-color";
import { Text } from "../../components/ui/text";

function statusOf(member: Salesman) {
  if (member.status === "inactive") return { label: "Inactive", dot: "bg-ash" };
  if (member.pendingActivation)
    return { label: "Awaiting first sign-in", dot: "bg-warning" };
  return { label: "Active", dot: "bg-success" };
}

export function AccessStatus({ member }: { member: Salesman }) {
  const { label, dot } = statusOf(member);
  return (
    <View className="flex-row items-center gap-2">
      <View className={`size-2 rounded-full ${dot}`} />
      <Text variant="caption" className="shrink font-body-medium">
        {label}
      </Text>
    </View>
  );
}

export function SalesmanRow({
  member,
  onPress,
}: {
  member: Salesman;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`View profile for ${member.username}, ${statusOf(member).label}, ${member.email}`}
      onPress={onPress}
      className="flex-row items-center gap-3 mb-2 rounded-10 border border-stone-border bg-surface p-4 active:bg-surface-recessed"
    >
      <View className="size-10 items-center justify-center rounded-full bg-stone-border">
        <Ionicons name="person-outline" size={20} />
      </View>
      <View className="flex-1 min-w-0 gap-1 md:flex-row md:items-center md:gap-4">
        <View className="md:flex-1 min-w-0">
          <Text variant="label-medium" color="midnight">
            {member.username}
          </Text>
          <Text variant="caption">{member.email}</Text>
        </View>
        <AccessStatus member={member} />
      </View>
      <Ionicons name="chevron-forward" size={18} />
    </Pressable>
  );
}

const statuses = [
  { key: undefined, label: "All" },
  { key: "active", label: "Active" },
  { key: "pending", label: "Pending" },
  { key: "inactive", label: "Inactive" },
] as const;

export function SalesmanFilters({
  data,
  input,
  setInput,
  status,
  onStatus,
}: {
  data?: Team;
  input: string;
  setInput: (input: string) => void;
  status: TeamQuery["status"];
  onStatus: (status: TeamQuery["status"]) => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 380;
  return (
    <>
      <View className="flex-row items-center gap-2 border border-ash rounded-pill bg-surface pl-4 pr-1">
        <Ionicons name="search-outline" size={18} />
        <TextInput
          placeholderTextColor={useThemeColor("graphite")}
          accessibilityLabel="Search by username"
          placeholder="Search by username"
          maxLength={100}
          value={input}
          onChangeText={setInput}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          className="flex-1 min-w-0 min-h-[48px] text-charcoal font-body text-[15px]"
        />
        {!!input && (
          <Button
            variant="secondary"
            className="w-[48px] px-0 bg-transparent"
            accessibilityLabel="Clear search"
            onPress={() => setInput("")}
          >
            <Ionicons name="close-circle" size={18} />
          </Button>
        )}
      </View>
      <View className="flex-row flex-wrap gap-2">
        {statuses.map(({ key, label }) => (
          <Button
            key={label}
            variant={status === key ? "primary" : "secondary"}
            accessibilityState={{ selected: status === key }}
            className={
              compact ? "grow basis-[45%] px-2" : "grow min-w-[48px] px-2"
            }
            onPress={() => {
              onStatus(key);
            }}
          >
            {key && data && !input.trim()
              ? `${label} ${data.counts[key]}`
              : label}
          </Button>
        ))}
      </View>
      {!!input.trim() && data && (
        <Text accessibilityLiveRegion="polite">
          {data.pagination.totalCount} matching{" "}
          {data.pagination.totalCount === 1 ? "profile" : "profiles"}
        </Text>
      )}
    </>
  );
}
