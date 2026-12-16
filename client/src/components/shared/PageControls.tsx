import { View } from "react-native";
import type { Pagination } from "@sales-app/shared";
import { Button } from "../ui/button";
import { Text } from "../ui/text";

interface PageControlsProps {
  pagination: Pagination;
  onPageChange: (page: number) => void;
}

export function PageControls({ pagination, onPageChange }: PageControlsProps) {
  const { currentPage, totalPages } = pagination;
  if (currentPage === 1 && totalPages <= 1) return null;

  return (
    <View className="flex-row flex-wrap items-center justify-between gap-2">
      <Button
        variant="secondary"
        className="px-4"
        disabled={currentPage === 1}
        onPress={() => onPageChange(currentPage - 1)}
      >
        Previous
      </Button>
      <Text accessibilityLiveRegion="polite">
        {currentPage <= totalPages
          ? `Page ${currentPage} of ${totalPages}`
          : "End of results"}
      </Text>
      <Button
        variant="secondary"
        className="px-4"
        disabled={currentPage >= totalPages}
        onPress={() => onPageChange(currentPage + 1)}
      >
        Next
      </Button>
    </View>
  );
}
