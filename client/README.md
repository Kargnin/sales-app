# Sales client development

Use Node.js 24.12 or newer. Run `npm ci` in the repository root. Start the [API and Firebase emulators](../server/README.md#run-locally) separately. Copy the [client environment example](.env.example) to `client/.env.local`. Restart Metro after changing public settings and rebuild exported bundles.

## Configure development and sign-in

- `EXPO_PUBLIC_API_URL` is the API origin, including any port, without a path. Better Auth uses `/api/auth`. Set the server's `BETTER_AUTH_URL` to its browser-reachable origin and `PUBLIC_APP_ORIGIN` to the exact web app origin. In hosted deployments use HTTPS and keep the web app and API on the same site so the browser accepts session cookies.
- The Android Emulator example targets the host API on port 3001, Auth on 19089 and Firestore on 18180. For local OAuth on a USB-connected Android device, forward all three ports with `adb reverse tcp:3001 tcp:3001`, `adb reverse tcp:19089 tcp:19089` and `adb reverse tcp:18180 tcp:18180`.
- For USB OAuth, set both the client's `EXPO_PUBLIC_API_URL` and the server's `BETTER_AUTH_URL` to exactly `http://localhost:3001`. Mixing `localhost` and `127.0.0.1` breaks the browser cookie handoff. Set `EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:19089` and `EXPO_PUBLIC_FIRESTORE_EMULATOR_HOST=127.0.0.1:18180` for the separate Firebase emulator connections. Device-only addresses are unsuitable as hosted OAuth redirects.
- Use the [Expo SDK 56 development build](https://docs.expo.dev/versions/v56.0.0/sdk/webbrowser/) with app ID `com.bmstudio.salesapp` and scheme `bmstudiosales`. Regenerate the Android project with `npx expo prebuild --platform android` and run `npm run android` after changing the native ID, scheme or plugins. An old installation with the previous scheme cannot handle the callback. Use `npm start` for later JavaScript changes or `npm run web` for web.
- Configure Google and Apple to return to the server at `/api/auth/callback/google` and `/api/auth/callback/apple` respectively. Better Auth then returns to `bmstudiosales://auth/callback` on native or `/auth/callback` on the configured web origin. The [Better Auth Expo plugin](https://better-auth.com/docs/integrations/expo) manages native cookies with SecureStore. The web browser manages its own HttpOnly cookie. The Firebase emulators do not emulate these external sign-in providers.
- For hosted builds use the Firebase **Web** app's public project ID, app ID and API key in the corresponding `EXPO_PUBLIC_FIREBASE_*` variables. Remove both emulator host variables. Keep service credentials, provider secrets and signing keys exclusively on the server.

### Google-only USB test

Use the [local Google server](../server/README.md#google-on-a-local-android-device) and a debug build with package `com.bmstudio.salesapp` and scheme `bmstudiosales`. If the native project still has the previous identifiers, regenerate it in a fresh checkout before building. Expo Go cannot handle this custom return scheme.

1. Keep the build's ignored `client/.env.local` in place. For [Android maps](#android-shop-maps), use the same restricted Maps key during prebuild and Metro startup. The [launcher](scripts/google-local.sh) loads just that file through Node, pins the local API and emulator values, and disables [Expo's automatic merging of other environment files](https://docs.expo.dev/guides/environment-variables/#disabling-environment-variables). The native key check still applies.
2. Stop any previous Metro server. With the USB device connected, run the following from the repository root.

   ```sh
   adb reverse tcp:3001 tcp:3001
   adb reverse tcp:19089 tcp:19089
   adb reverse tcp:18180 tcp:18180
   adb reverse tcp:8081 tcp:8081
   npm run start:google-local --workspace=client
   ```

3. Open the installed debug app or run `npm run android --workspace=client -- --no-bundler` in another terminal to build and install it. Choose **Continue with Google**. The browser returns to `http://localhost:3001/api/auth/callback/google`, then the app opens at `bmstudiosales://auth/callback`.
4. Sign out after testing. Stop Metro and the API before switching back to the standard commands. Leave `EXPO_PUBLIC_AUTH_PROFILE` and `AUTH_PROFILE` unset for standard builds. Only the explicit `google-local` development profile hides Apple.

## Check a session

Run `npm run typecheck` and `npm test -- --runInBand` in this directory. Tests use controlled provider responses. When providers are configured, sign in with a verified account. Create a business or accept the matching invitation. Opening a Product exchanges the live Better Auth session for an in-memory Firebase grant and reads its authorized Firestore projection from the server.

Stop the API and restart the client while the emulators remain running. Confirm that private views stay hidden. Restart the API and choose **Try again**. Verify that the same account returns. Sign out, then use a different tenant and confirm the first account's Team and Products do not appear. If sign-out cannot be confirmed, reconnect and retry before leaving a shared device.

## PostHog reporting

Leave reporting unconfigured for development, emulators and ordinary CI. For an approved release build, set `EXPO_PUBLIC_POSTHOG_TOKEN` to the Sales App public project token (`phc_`) and `EXPO_PUBLIC_POSTHOG_HOST` to its exact ingestion origin, `https://us.i.posthog.com` or `https://eu.i.posthog.com`. Never supply a personal key. Use a separate project for controlled hosted verification. Enable exception collection in that project's [error tracking settings](https://posthog.com/docs/error-tracking/installation/react-native). Debug builds, demo Firebase projects, emulator settings and absent or invalid configuration disable reporting.

Android prebuild and JS bundling must use the same configuration. When adding, changing or removing settings, stop Metro, rerun `npx expo prebuild --platform android` and rebuild the app. Restart development with `npx expo start --clear`. To prevent cached build settings crossing between exports, run each measurement or release export with a fresh temporary directory, for example `TMPDIR="$(mktemp -d)" npx expo export --platform android --clear`. Use the equivalent command for web. Set `EXPO_NO_DOTENV=1` when supplying all settings through the build environment.

- The [shared allowlist](../packages/shared/src/schemas/telemetry.schemas.ts) permits sign-in, Shop review and Order submission outcomes. A successful Shop review means the server accepted the decision, including a rejection. Visit submission belongs to the Salesman workflow. No account is identified. Private-state cleanup rotates the anonymous JS ID and retains SDK opt-out. The SDK can retry already filtered events using their original anonymous IDs.
- The [React Native SDK](https://posthog.com/docs/libraries/react-native) handles JS crashes and unhandled rejections. Expo Router reports render failures and web also listens for browser errors. Only fixed diagnostic values, severity, bundle positions and a Metro debug UUID may survive in the exception payload. Screen, touch, console, replay, flag evaluation, push, surveys, person profiles and GeoIP enrichment are off. Browser requests omit cookies and the referrer.
- The [Android SDK](https://posthog.com/docs/error-tracking/installation/android) separately filters fatal JVM errors to an allowlisted class or generic type. Android 12 and later can report native signals on the next launch with machine addresses and matching build IDs. Each report has an unrelated random ID. Native reporting has its own configuration and no account binding. No in-app consent switch is provided. Native iOS crash collection remains open at REL-01.

Run `npm test -- --runInBand src/__tests__/lib/telemetry` here. After Android prebuild, run `./gradlew :app:testDebugUnitTest --tests telemetry.CrashesTest` from `client/android` with a local JDK 17 toolchain. These tests intercept the SDKs' serialized requests locally, including synthetic failures. At REL-01, test delivery and [symbolication](https://posthog.com/docs/error-tracking/upload-source-maps/react-native) on controlled builds. Metro embeds debug IDs. This project does not upload symbols or source maps automatically. Keep maps and upload credentials outside the public app and web output.

## Native Visit evidence

FND-06 provides the [native capture and upload helper](src/lib/visitPhoto.native.ts). Run `npm test -- --runInBand src/__tests__/lib/visitPhoto.test.ts` from `client` to exercise it with controlled camera, cache and network events. The Salesman screen belongs to SAL-05 after the Admin gate.

1. Call `requestVisitCamera()` when a Salesman requests a photo. On permission grant it returns `null`. Mount one [Expo SDK 56 CameraView](https://docs.expo.dev/versions/v56.0.0/sdk/camera/) and wait for `onCameraReady`. Call `captureVisitPhoto(cameraRef.current, shopId)` on shutter press while the preview is active.
2. A successful capture yields an in-memory draft handle. [ImageManipulator](https://docs.expo.dev/versions/v56.0.0/sdk/imagemanipulator/) resizes the native photo to at most 2,048 pixels on its longest edge and saves a JPEG in private cache. Call `draft.upload(onProgress)` to send it through a foreground [File upload task](https://docs.expo.dev/versions/v56.0.0/sdk/filesystem/#createuploadtaskurl-options). Byte progress only measures transfer. Keep the acknowledged receipt for the Visit command. The helper deletes the local file on acknowledgement.
3. After a failed transfer or `draft.cancel()`, explicitly retry with `draft.upload(onProgress)` to reuse the same capture time, file and upload ID. Call `draft.discard()` when retaking a photo or abandoning an unattached upload. The next session reset removes leftover local files. The server also cleans up abandoned uploads when the device could not confirm deletion.
4. Permission and camera failures produce an explicit missing-photo reason. After a failed upload, offer retry or let the Salesman choose to proceed with `missingVisitPhoto("upload_failed")` and discard the draft. Missing evidence requires Admin review.

Rebuild the native app after the camera plugin change. At SAL-05 verify permission denial, image orientation, slow transfer, cancellation, retry and account changes on Android hardware. Verify the saved photo from a second authorized session.

## Salesman Shop checks

Use the [local Salesman fixtures](../server/README.md#salesman-access-demo). At `/field`, open **Available Shops** and check that a colleague’s approved Shop appears. Search by name prefix, reverse the sort order and move between pages. Switch to **My Submissions** and filter by approval status. On a configured native build, **Switch to Map view** shows the current page. Select a pin and open details from its highlighted row.

For an approved Shop, check **Call**, **WhatsApp** and **Directions**. These controls open the dialer, a chat without a prefilled message or directions to the recorded coordinates only after a tap. Phone numbers, addresses and location trust are visible independently of an embedded map. Pending and rejected submissions have no contact actions.

Open the bell, then **View shop** on a rejection notice. Verify the current reason, refresh after a resubmission and check that the old reason disappears. **Back** returns to the inbox without marking the notice as read. An archived Shop is unavailable. The avatar opens the account page.

Run `npm test -- --runInBand FieldShopDetail` from `client` to check the guarded routes, refresh failures and external links without launching other apps. Verify real link handlers and signed map tiles separately on Android.

## Android shop maps

Set `GOOGLE_MAPS_ANDROID_API_KEY` in `client/.env.local` for a local Android build or in the release build environment. Use a key restricted to the Maps SDK for Android, the Android package name, and the signing certificate SHA-1 for the installed build. Follow the [Expo SDK 56 Maps setup](https://docs.expo.dev/versions/v56.0.0/sdk/map-view/) for provider configuration. Never commit the key or place it in an `EXPO_PUBLIC_` variable. Android packages contain the key, so provider restrictions are essential.

After adding, rotating or removing a key, run `npx expo prebuild --platform android` from this directory, then rebuild and reinstall with `npm run android`. Restarting Metro alone cannot update the installed manifest. The build exposes only a boolean to JavaScript and enables embedded maps when the generated manifest matches the configured key.

A local build without the key shows a configuration error on Shops, Shop details and the location form. Current location, manual coordinates and Open in Maps remain independent. Web has no embedded maps. iOS uses Apple Maps.

Before distributing an Android release, build with the release key and verify map tiles, the Shops map toggle, Shop detail preview and pin placement on the signed build. The local configuration check cannot verify provider authorization.
