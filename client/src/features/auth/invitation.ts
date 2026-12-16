import { create } from "zustand";
import { verifyInviteSchema } from "@sales-app/shared";

// Keep links out of query keys, API paths and provider callback URLs. A web
// redirect replaces this page, so hand off the token only within this tab.
const storageKey = "sales.pendingInvitation";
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
  if (process.env.EXPO_OS !== "web") return;
  const { token } = useInvitation.getState();
  if (token) sessionStorage.setItem(storageKey, token);
  else sessionStorage.removeItem(storageKey);
}

export function finishRedirect() {
  if (process.env.EXPO_OS !== "web") return;
  const token = sessionStorage.getItem(storageKey);
  sessionStorage.removeItem(storageKey);
  if (token) receiveInvitation(token);
}
