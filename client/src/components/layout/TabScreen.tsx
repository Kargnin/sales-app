import {
  View,
  ScrollView,
  type ScrollViewProps,
  type ViewProps,
} from "react-native";
import { cn } from "../../lib/utils";

interface TabScreenProps extends ViewProps {
  header?: React.ReactNode;
  className?: string;
  contentClassName?: string;
  keyboardShouldPersistTaps?: ScrollViewProps["keyboardShouldPersistTaps"];
  children: React.ReactNode;
}

export function TabScreen({
  header,
  className,
  contentClassName,
  keyboardShouldPersistTaps,
  children,
  style,
  ...props
}: TabScreenProps) {
  return (
    <View
      className={cn("flex-1 bg-canvas", className)}
      style={style}
      {...props}
    >
      {header}
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 16 }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        showsVerticalScrollIndicator={false}
      >
        <View className={cn("flex-1", contentClassName)}>{children}</View>
      </ScrollView>
    </View>
  );
}
