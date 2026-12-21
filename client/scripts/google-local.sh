#!/bin/sh
set -eu

# Keep the Maps key from this build's .env.local. Explicit process settings
# take precedence over file values. Expo must not merge other env files.
unset GOOGLE_MAPS_ANDROID_API_KEY
export EXPO_NO_DOTENV=1
export EXPO_PUBLIC_AUTH_PROFILE=google-local
export EXPO_PUBLIC_API_URL=http://localhost:3001
export EXPO_PUBLIC_FIREBASE_PROJECT_ID=demo-sales-app
export EXPO_PUBLIC_FIREBASE_API_KEY=demo
export EXPO_PUBLIC_FIREBASE_APP_ID=demo
export EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:19089
export EXPO_PUBLIC_FIRESTORE_EMULATOR_HOST=127.0.0.1:18180
exec node --dns-result-order=ipv4first --env-file=.env.local "$(command -v expo)" start --localhost --port 8081 --clear
