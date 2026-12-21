import { useEmployees } from "../../hooks/queries/useEmployees";
import { ApiError } from "../../lib/apiClient";
import { useCursorPages } from "../../hooks/useCursorPages";
import { useOnline } from "../../hooks/useOnline";
import { PageControls } from "../../components/shared/PageControls";
import { LoadError } from "../../components/shared/LoadError";
import { View } from "react-native";
import {
  visitListItemSchema,
  type Salesman,
  type VisitListItem,
} from "@sales-app/shared";
import { Button } from "../../components/ui/button";
import { Text } from "../../components/ui/text";
import { reviewLabels } from "./visit-labels";

export type VisitFilters = {
  period?: "Today" | "This week";
  salesman?: Pick<Salesman, "id" | "username">;
  status?: VisitListItem["reviewStatus"] | "review";
};

export function dateRange(period: VisitFilters["period"]) {
  if (!period) return {};
  // Show local calendar days. The server's upper bound is exclusive.
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (period === "This week")
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const end = new Date(start);
  end.setDate(start.getDate() + (period === "Today" ? 1 : 7));
  return { from: start.toISOString(), until: end.toISOString() };
}

type Props = {
  filters: VisitFilters;
  onChange: (next: VisitFilters) => void;
};

export function HistoryShortcuts({
  filters,
  onChange,
  showQueue,
}: Props & { showQueue?: boolean }) {
  const { period, salesman, status } = filters;
  const queue = status === "review";
  return (
    <View className="flex-row flex-wrap gap-2">
      <Button
        className="min-w-[48px] px-3"
        variant={!period && !status && !salesman ? "primary" : "secondary"}
        accessibilityState={{ selected: !period && !status && !salesman }}
        onPress={() => onChange({})}
      >
        All
      </Button>
      {(["Today", "This week"] as const).map((value) => (
        <Button
          key={value}
          className="px-3"
          variant={period === value ? "primary" : "secondary"}
          accessibilityState={{ selected: period === value }}
          onPress={() =>
            onChange({
              ...filters,
              period: period === value ? undefined : value,
            })
          }
        >
          {value}
        </Button>
      ))}
      {showQueue && (
        <Button
          className="px-3"
          variant={queue ? "primary" : "secondary"}
          accessibilityState={{ selected: queue }}
          onPress={() =>
            onChange({ ...filters, status: queue ? undefined : "review" })
          }
        >
          Review queue
        </Button>
      )}
      {status && status !== "review" && (
        <Button
          className="px-3"
          accessibilityLabel={`Clear filter ${reviewLabels[status]}`}
          onPress={() => onChange({ ...filters, status: undefined })}
        >{`${reviewLabels[status]} ×`}</Button>
      )}
      {salesman && (
        <Button
          className="px-3"
          accessibilityLabel={`Clear filter ${salesman.username}`}
          onPress={() => onChange({ ...filters, salesman: undefined })}
        >{`${salesman.username} ×`}</Button>
      )}
    </View>
  );
}

export function VerificationFilter({ filters, onChange }: Props) {
  return (
    <>
      <Text variant="heading-sm" role="heading" color="charcoal">
        Verification
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {visitListItemSchema.shape.reviewStatus.options.map((value) => (
          <Button
            key={value}
            className="px-3"
            variant={filters.status === value ? "primary" : "secondary"}
            accessibilityState={{ selected: filters.status === value }}
            onPress={() =>
              onChange({
                ...filters,
                status: filters.status === value ? undefined : value,
              })
            }
          >
            {reviewLabels[value]}
          </Button>
        ))}
      </View>
    </>
  );
}

export function SalesmanFilter({ filters, onChange }: Props) {
  const pages = useCursorPages();
  const online = useOnline();
  const { data, error, refetch, isFetching } = useEmployees(pages.position);
  const denied = error instanceof ApiError && error.status === 403;
  return (
    <>
      <Text variant="heading-sm" color="charcoal" role="heading">
        Salesman
      </Text>
      {denied ? (
        <Text role="alert">You don’t have access to the team.</Text>
      ) : !online ? (
        <Text role="alert">
          {data?.salesmen.length
            ? "You’re offline. Showing saved team members."
            : data
              ? "You’re offline. Reconnect to refresh the team."
              : "Reconnect to load the team."}
        </Text>
      ) : error ? (
        <LoadError
          message={
            data?.salesmen.length
              ? "Couldn’t refresh. Showing saved team members."
              : "Couldn’t load the team."
          }
          onRetry={refetch}
          retrying={isFetching}
        />
      ) : isFetching ? (
        <Text role="status">{data ? "Refreshing team…" : "Loading team…"}</Text>
      ) : null}
      {data && !denied && (
        <View className="gap-2">
          {data.salesmen.length === 0 && online && !error && !isFetching && (
            <Text>No Salesmen on this page.</Text>
          )}
          {data.salesmen.map(({ id, username, email }) => {
            const selected = filters.salesman?.id === id;
            return (
              <Button
                key={id}
                className="px-3"
                variant={selected ? "primary" : "secondary"}
                accessibilityState={{ selected }}
                onPress={() =>
                  onChange({
                    ...filters,
                    salesman: selected ? undefined : { id, username },
                  })
                }
              >{`${username} · ${email}`}</Button>
            );
          })}
        </View>
      )}
      {!denied && <PageControls pages={pages} pagination={data?.pagination} />}
    </>
  );
}
