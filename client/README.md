# Sales client development

Use Node.js 24.12 or newer. Run `npm ci` in the repository root. Start the [API and Firebase emulators](../server/README.md#run-locally) separately. Copy the [client environment example](.env.example) to `client/.env.local`. Restart Metro after changing public settings and rebuild exported bundles.

## Configure development and sign-in

- `EXPO_PUBLIC_API_URL` is the API origin, including any port, without a path. Better Auth uses `/api/auth`. Set the server's `BETTER_AUTH_URL` to its browser-reachable origin and `PUBLIC_APP_ORIGIN` to the exact web app origin. In hosted deployments use HTTPS and keep the web app and API on the same site so the browser accepts session cookies.
- The Android Emulator example targets the host API on port 3001, Auth on 19089 and Firestore on 18180. For local OAuth on a USB-connected Android device, forward all three ports with `adb reverse tcp:3001 tcp:3001`, `adb reverse tcp:19089 tcp:19089` and `adb reverse tcp:18180 tcp:18180`.
- For USB OAuth, set both the client's `EXPO_PUBLIC_API_URL` and the server's `BETTER_AUTH_URL` to exactly `http://localhost:3001`. Mixing `localhost` and `127.0.0.1` breaks the browser cookie handoff. Set `EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:19089` and `EXPO_PUBLIC_FIRESTORE_EMULATOR_HOST=127.0.0.1:18180` for the separate Firebase emulator connections. Device-only addresses are unsuitable as hosted OAuth redirects.
- Use the [Expo SDK 56 development build](https://docs.expo.dev/versions/v56.0.0/sdk/webbrowser/) with app ID `com.bmstudio.salesapp` and scheme `bmstudiosales`. Regenerate the Android project with `npx expo prebuild --platform android` and run `npm run android` after changing the native ID, scheme or plugins. An old installation with the previous scheme cannot handle the callback. Use `npm start` for later JavaScript changes or `npm run web` for web.
- Configure Google and Apple to return to the server at `/api/auth/callback/google` and `/api/auth/callback/apple` respectively. Better Auth then returns to `bmstudiosales://auth/callback` on native or `/auth/callback` on the configured web origin. The [Better Auth Expo plugin](https://better-auth.com/docs/integrations/expo) manages native cookies with SecureStore. The web browser manages its own HttpOnly cookie. The Firebase emulators do not emulate these external sign-in providers.
- For hosted builds use the Firebase **Web** app's public project ID, app ID and API key in the corresponding `EXPO_PUBLIC_FIREBASE_*` variables. Remove both emulator host variables. Keep service credentials, provider secrets and signing keys exclusively on the server.

## Check a session

Run `npm run typecheck` and `npm test -- --runInBand` in this directory. Tests use controlled provider responses. When providers are configured, sign in with a verified account. Create a business or accept the matching invitation. Opening a Product exchanges the live Better Auth session for an in-memory Firebase grant and reads its authorized Firestore projection from the server.

Stop the API and restart the client while the emulators remain running. Confirm that private views stay hidden. Restart the API and choose **Try again**. Verify that the same account returns. Sign out, then use a different tenant and confirm the first account's Team and Products do not appear. If sign-out cannot be confirmed, reconnect and retry before leaving a shared device.

## Android shop maps

Set `GOOGLE_MAPS_ANDROID_API_KEY` in `client/.env.local` for a local Android build or in the release build environment. Use a key restricted to the Maps SDK for Android, the Android package name, and the signing certificate SHA-1 for the installed build. Follow the [Expo SDK 56 Maps setup](https://docs.expo.dev/versions/v56.0.0/sdk/map-view/) for provider configuration. Never commit the key or place it in an `EXPO_PUBLIC_` variable. Android packages contain the key, so provider restrictions are essential.

After adding, rotating or removing a key, run `npx expo prebuild --platform android` from this directory, then rebuild and reinstall with `npm run android`. Restarting Metro alone cannot update the installed manifest. The build exposes only a boolean to JavaScript and enables embedded maps when the generated manifest matches the configured key.

A local build without the key shows a configuration error on Shops, Shop details and the location form. Current location, manual coordinates and Open in Maps remain independent. Web has no embedded maps. iOS uses Apple Maps.

Before distributing an Android release, build with the release key and verify map tiles, the Shops map toggle, Shop detail preview and pin placement on the signed build. The local configuration check cannot verify provider authorization.
