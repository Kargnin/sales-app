import { create } from "zustand";
import { Platform } from "react-native";
import { verifyInviteSchema } from "@sales-app/shared";

// Keep links out of query keys, API paths and provider callback URLs. A web
// redirect replaces this page, so hand off the token only within this tab.
const storageKey = "sales.pendingInvitation";
export const storageError = "Allow site storage in your browser and try again.";
export const useInvitation = create<{ token: string | null }>(() => ({
  token: null,
}));

export function receiveInvitation(fragment: unknown) {
  const result = verifyInviteSchema.safeParse({ token: fragment });
  useInvitation.setState({ token: result.success ? result.data.token : null });
  return result.success;
}

export function discardInvitation() {
  useInvitation.setState({ token: null });
}

export function prepareRedirect() {
  if (Platform.OS !== "web") return true;
  const { token } = useInvitation.getState();
  try {
    if (token) sessionStorage.setItem(storageKey, token);
    else sessionStorage.removeItem(storageKey);
    return true;
  } catch {
    return false;
  }
}

export function finishRedirect() {
  if (Platform.OS !== "web") return true;
  try {
    const token = sessionStorage.getItem(storageKey);
    sessionStorage.removeItem(storageKey);
    if (token) receiveInvitation(token);
    return true;
  } catch {
    return false;
  }
}
