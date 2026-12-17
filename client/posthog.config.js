// Expo inlines these public build settings in JS. Android prebuild consumes
// the same settings to configure the native crash handler before JS starts.
function posthogSettings({
  token = process.env.EXPO_PUBLIC_POSTHOG_TOKEN,
  host = process.env.EXPO_PUBLIC_POSTHOG_HOST,
  project = process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  firestoreEmulator = process.env.EXPO_PUBLIC_FIRESTORE_EMULATOR_HOST,
  authEmulator = process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST,
} = {}) {
  if (
    !token ||
    !/^phc_[a-zA-Z0-9_-]+$/.test(token) ||
    (host !== "https://us.i.posthog.com" &&
      host !== "https://eu.i.posthog.com") ||
    !project ||
    project.startsWith("demo-") ||
    firestoreEmulator ||
    authEmulator
  )
    return null;
  return { token, host };
}

module.exports = { posthogSettings };
