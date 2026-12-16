export const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL?.replace(
  /\/+$/,
  "",
);

export const FIREBASE_SETTINGS = {
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
  authHost: process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST,
  dbHost: process.env.EXPO_PUBLIC_FIRESTORE_EMULATOR_HOST,
};
