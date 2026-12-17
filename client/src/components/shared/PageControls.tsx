import { View } from "react-native";
import type { Pagination } from "@sales-app/shared";
import type { useCursorPages } from "../../hooks/useCursorPages";
import { Button } from "../ui/button";
import { Text } from "../ui/text";

interface PageControlsProps {
  pagination?: Pagination;
  pages: ReturnType<typeof useCursorPages>;
}

export function PageControls({ pagination, pages }: PageControlsProps) {
  // A failed continuation must leave a way back to the prior results.
  if (!pagination) {
    return pages.cursor ? (
      <Button variant="secondary" onPress={pages.previous}>
        Back to results
      </Button>
    ) : null;
  }
  const { currentPage, totalPages, nextCursor } = pagination;
  if (currentPage === 1 && !nextCursor) return null;

  return (
    <View className="flex-row flex-wrap items-center justify-between gap-2">
      <Button
        variant="secondary"
        className="px-4"
        disabled={currentPage === 1}
        onPress={pages.previous}
      >
        {currentPage > 2 && pages.historySize === 1 ? "First" : "Previous"}
      </Button>
      <Text accessibilityLiveRegion="polite">
        {currentPage <= totalPages
          ? `Page ${currentPage} of ${totalPages}`
          : "End of results"}
      </Text>
      <Button
        variant="secondary"
        className="px-4"
        disabled={!nextCursor}
        onPress={() => {
          if (nextCursor) pages.next(nextCursor);
        }}
      >
        Next
      </Button>
    </View>
  );
}
