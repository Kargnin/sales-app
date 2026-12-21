import { AppState, Platform } from "react-native";
import { addNetworkStateListener } from "expo-network";
import { focusManager, onlineManager } from "@tanstack/react-query";

// TanStack already observes browser visibility and connectivity. Native
// lifecycle events trigger the same active reads, never a business command.
export function observeReadLifecycle() {
  if (Platform.OS === "web") return;
  const app = AppState.addEventListener("change", (state) => {
    focusManager.setFocused(state === "active");
  });
  const network = addNetworkStateListener(
    ({ isConnected, isInternetReachable }) => {
      if (isConnected !== undefined) {
        onlineManager.setOnline(isConnected && isInternetReachable !== false);
      }
    },
  );
  return () => {
    app.remove();
    network.remove();
  };
}
