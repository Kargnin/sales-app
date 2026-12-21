import { useSyncExternalStore } from "react";
import { onlineManager } from "@tanstack/react-query";

const isOnline = () => onlineManager.isOnline();

export function useOnline() {
  return useSyncExternalStore(onlineManager.subscribe, isOnline, isOnline);
}
