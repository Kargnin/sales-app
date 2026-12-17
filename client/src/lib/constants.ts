import { isGoogleLocalProfile } from "@sales-app/shared";

export const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL?.replace(
  /\/+$/,
  "",
);

export const UMAMI_ENABLED = process.env.EXPO_PUBLIC_UMAMI_ENABLED === "true";

export const FIREBASE_SETTINGS = {
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
  authHost: process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST,
  dbHost: process.env.EXPO_PUBLIC_FIRESTORE_EMULATOR_HOST,
};

// RET-02 removes this restriction once the public Order Status page is live.
export function canShareOrderStatusLink() {
  const { projectId, authHost, dbHost } = FIREBASE_SETTINGS;
  return Boolean(projectId?.startsWith("demo-") && authHost && dbHost);
}

export const GOOGLE_LOCAL = isGoogleLocalProfile({
  profile: process.env.EXPO_PUBLIC_AUTH_PROFILE,
  development: __DEV__,
  apiUrl: API_BASE_URL,
  ...FIREBASE_SETTINGS,
});
