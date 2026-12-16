import { Directory, Paths } from "expo-file-system";
import { Platform } from "react-native";

export function visitPhotoDirectory() {
  return new Directory(Paths.cache, "visit-photo-drafts");
}

// Session hydration also removes abandoned files after a process restart.
export function clearVisitPhotoCache() {
  if (Platform.OS === "web") return;
  try {
    const drafts = visitPhotoDirectory();
    if (drafts.exists) drafts.delete();
  } catch {
    // Cache cleanup must never block session revocation. Retry at next reset.
  }
}
