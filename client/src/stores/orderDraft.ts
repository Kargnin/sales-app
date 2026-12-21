import { Directory, File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { create } from "zustand";
import {
  orderDraftSchema,
  submissionIdSchema,
  type OrderDraft,
  type User,
} from "@sales-app/shared";

type Draft = {
  items: OrderDraft["items"];
  submissionId: string | null;
};

const empty: Draft = { items: [], submissionId: null };
export const useOrderDraft = create<
  Draft & { scope: string | null; unreadable: boolean }
>(() => ({ ...empty, scope: null, unreadable: false }));

function scopeFor(user: User) {
  return `${user.tenantId}.${user.id}`;
}

function directory() {
  return new Directory(Paths.document, "order-entry");
}

// Hydration temporarily has no user. Open the private directory only once
// membership is known, or erase it on sign-out and account changes.
export function openOrderDraft(user: User | null) {
  const scope = user && scopeFor(user);
  const state = { ...empty, scope, unreadable: false };
  try {
    if (Platform.OS !== "web") {
      const root = directory();
      if (root.exists) {
        const folder = scope && new Directory(root, scope);
        if (!folder || !folder.exists) root.delete();
        else {
          const items = new File(folder, "items.json");
          const pending = new File(folder, "submission-id");
          if (pending.exists)
            state.submissionId = submissionIdSchema.parse(pending.textSync());
          if (items.exists)
            state.items = orderDraftSchema.shape.items.parse(
              JSON.parse(items.textSync()),
            );
        }
      }
    }
  } catch {
    // A storage problem must neither prevent session revocation nor silently
    // replace an unreadable attempt with a second submission.
    state.unreadable = true;
  }
  useOrderDraft.setState(state);
}

// One bounded draft. The separate opaque marker lets a restarted app ask
// for the outcome of a command without saving a request or receipt.
export function updateOrderDraft(user: User, change: Partial<Draft>) {
  const scope = scopeFor(user);
  if (scope !== useOrderDraft.getState().scope)
    throw new Error("Account changed. Please try again.");
  try {
    if (Platform.OS !== "web") {
      const folder = new Directory(directory(), scope);
      folder.create({ intermediates: true, idempotent: true });
      if (change.items) {
        const file = new File(folder, "items.json");
        if (change.items.length)
          file.write(
            JSON.stringify(orderDraftSchema.shape.items.parse(change.items)),
          );
        else if (file.exists) file.delete();
      }
      if (change.submissionId !== undefined) {
        const file = new File(folder, "submission-id");
        if (change.submissionId)
          file.write(submissionIdSchema.parse(change.submissionId));
        else if (file.exists) file.delete();
      }
    }
  } catch {
    throw new Error(
      "Couldn’t update the draft on this device. Check free space and retry.",
    );
  }
  useOrderDraft.setState({ ...change, unreadable: false });
}

export function clearOrderDraft(user: User) {
  updateOrderDraft(user, empty);
}
