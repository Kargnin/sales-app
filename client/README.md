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

## Umami reporting

Leave reporting off for development, demo projects, emulators and ordinary CI. To enable it in a release, configure the [server](../server/README.md) with `UMAMI_WEBSITE_ID`. Set `EXPO_PUBLIC_UMAMI_ENABLED=true` on the client alongside a hosted Firebase project and an HTTPS API origin. The app sends only to `POST /api/telemetry` on its own server. Keep the website ID and all provider credentials out of the app. No browser analytics script, automatic page tracking or replay is installed.

- The [shared contract](../packages/shared/src/schemas/telemetry.schemas.ts) allows sign-in, Shop review, Visit submission and Order submission outcomes. Success means server acknowledgement. A successful Shop review may be an approved or rejected Shop. A Visit submission reports the Salesman’s check-in request. An in-memory random UUID rotates when private state clears. The app omits cookies and referrers, skips retries and never waits for reporting to complete before continuing a workflow.
- Expo Router reports render failures. Browser and React Native handlers report uncaught errors and unhandled promise rejections on web and Hermes. Diagnostics contain a fixed kind, component, category, platform, app version and up to 24 numeric bundle positions. No message, raw stack, filenames, URLs, identifiers from the app or business data are sent. A fatal error that stops the process before transmission can be lost.
- On Android 11 and later, the [local Expo module](modules/exit-history/android/src/main/java/sales/telemetry/ExitHistoryModule.kt) reads only timestamps and runtime or native crash reason codes from up to eight recent process exits. The next enabled launch of the same release reports each crash once with an independent random UUID. The private marker stores only the previous launch time and release. Disabling reporting removes it. No trace files, dumps, OS messages or native symbols leave the device. Android 10 and earlier and iOS have JS reports only. OS exit records may be unavailable, and a fatal JS error that also terminates Android may produce both kinds of report.

### Verify a build

Regenerate the Android project from a clean checkout with `npx expo prebuild --platform android` and rebuild after native changes. Run `npm test -- --runInBand src/__tests__/lib/telemetry` here and `./gradlew :exit-history:testDebugUnitTest` from `client/android` with a local JDK 17 toolchain. These use controlled transports and synthetic OS histories. Check actual delivery, device exits and local symbolication with a separate controlled project at REL-01.

Use a unique numeric `expo.version` in `app.json` for each release. Keep the matching source maps from that build privately by release and platform. Never publish the maps in the web output. For a measurement export use `TMPDIR="$(mktemp -d)" npx expo export --platform android --clear --source-maps` and the equivalent for web. Use a fresh temporary directory and restart Metro with `npx expo start --clear` after changing settings so cached environment values do not cross builds. Set `EXPO_NO_DOTENV=1` if supplying all settings through the build environment. To resolve a reported line and zero-based column locally, run `npx metro-symbolicate <matching-map> <line> <column>` from the client directory.

## Native Visit evidence

FND-06 provides the [native capture and upload helper](src/lib/visitPhoto.native.ts). Run `npm test -- --runInBand src/__tests__/lib/visitPhoto.test.ts` from `client` to exercise it with controlled camera, cache and network events. The [Salesman check-in screen](app/field/visits/start.tsx) supports native mobile only.

1. Call `requestVisitCamera()` when a Salesman requests a photo. On permission grant it returns `null`. Mount one [Expo SDK 56 CameraView](https://docs.expo.dev/versions/v56.0.0/sdk/camera/) and wait for `onCameraReady`. Call `captureVisitPhoto(cameraRef.current, shopId)` on shutter press while the preview is active.
2. A successful capture yields an in-memory draft handle. [ImageManipulator](https://docs.expo.dev/versions/v56.0.0/sdk/imagemanipulator/) resizes the full frame proportionally to at most 2,048 pixels on its longest edge and saves one JPEG in private cache. The form shows a small native thumbnail of the same frame while collecting GPS, uploading or waiting for a retry. Call `draft.upload(onProgress)` to send the JPEG through a foreground [File upload task](https://docs.expo.dev/versions/v56.0.0/sdk/filesystem/#createuploadtaskurl-options). Byte progress only measures transfer. Keep the acknowledged receipt for the Visit command. Acknowledgement or discard releases the thumbnail and deletes the local file.
3. After a failed transfer or `draft.cancel()`, explicitly retry with `draft.upload(onProgress)` to reuse the same capture time, file and upload ID. Call `draft.discard()` when retaking a photo or abandoning an unattached upload. The next session reset removes leftover local files. The server also cleans up abandoned uploads when the device could not confirm deletion.
4. Permission and camera failures produce an explicit missing-photo reason. After a failed upload, offer retry or let the Salesman choose to proceed with `missingVisitPhoto("upload_failed")` and discard the draft. Missing evidence requires Admin review.

The portrait camera fits a 3:4 frame between its controls. Android requests a fitted 4:3 camera stream and iOS uses the Photo preset. To check a device, frame a subject with a visible marker near each corner. Compare all four markers in the live preview, the thumbnail and **View photo** in Admin. The viewer fits the entire JPEG using its own dimensions, including when the camera returns a different ratio.

Rebuild the native app after camera plugin changes. Repeat checks for framing, permission denial, image orientation, slow transfer, cancellation, retry and account changes on Android hardware at SAL-09.

### Check in and finish a Visit

Use [local test accounts and storage](../server/README.md#salesman-visit-recovery) with two Salesmen in the same Tenant and an approved Shop. In the native app, sign in as one Salesman.

1. Open **Shops** → **Available Shops**, select the Shop and choose **Start visit**. Enter a note, tap **Open camera** and grant access if prompted. The keyboard closes and the rear camera opens over the form. Try **Close camera** (×) or Android Back. Confirm the note remains and no GPS capture starts.
2. Reopen the camera, frame the entrance and tap the round **Take photo** button. The popup closes automatically. Stay near the entrance for two high-accuracy GPS fixes. If permissions or capture fail, inspect the reason and choose **Retake evidence** or **Continue for Admin review**. A camera that fails to start within 15 seconds of opening the preview counts as unavailable.
3. Choose **Check in**. Wait for the server to acknowledge the Visit. Open the same Shop from another Salesman account. Check that the occupied Shop shows the visitor and deadline without exposing their evidence.
4. Return through **Visits** and choose **Finish without Order**. Check the receipt. For a Visit awaiting review, record a decision as Admin, then open **View visit** in the Salesman inbox. An Admin decision and automatic verification have distinct labels.
5. On a separate test run, interrupt an acknowledgement. Choose **Check and retry start** or **Check and retry finish**. Each checks the server before resending an unchanged command. After leaving the form, check **Visits** for unfinished work.

Run `npm test -- --runInBand FieldVisits VisitCapture visitPhoto` from `client` for the route, permission and retry tests.

## Salesman Order entry

Use the [local Order checks](../server/README.md#salesman-order-recovery) with an available Shop and active Products.

1. Open **Shops** → **Available Shops**, select a Shop and choose **Phone order**. Search by Product name and enter quantities. Choose **Review order**, edit a quantity and **Recheck total**. Change a price as Admin before placing the Order. Verify the revised server total and choose **Confirm updated order**. Check the receipt and return to the Shop.
2. Check in and choose **Finish with Order**. The Visit fixes the Shop and records in-person intake. Choose **Place order and finish visit**. Use **Back** to check the Visit receipt, then **View order** to reopen the Order. Repeat with missing evidence or an expired session and check the Visit Review Hold separately from fulfilment.
3. Leave an unsent draft and restart the mobile app. On **Shops**, choose **Resume order draft**. Reselect the Visit or phone Shop and confirm where to use the saved quantities. Only Product IDs and quantities belong to the draft. The app keeps a separate submission ID for uncertain outcomes.
4. Interrupt a submission response. Reconnect and verify no automatic submission. Choose **Check submission** to recover the receipt. If the server has no receipt, review again and retry explicitly with the same submission ID.

Run `npm test -- --runInBand OrderEntry FieldVisits` from `client` for the guarded routes, revalidation, interrupted submissions and return navigation.

## Salesman Shop checks

Use the [local Salesman fixtures](../server/README.md#salesman-access-demo). At `/field`, open **Available Shops** and check that a colleague’s approved Shop appears. Search by name prefix, reverse the sort order and move between pages. Switch to **My Submissions** and filter by approval status. On a configured native build, return to **Available Shops** and follow the [map walkthrough](#explore-shops-by-area).

For an approved Shop, check **Call**, **WhatsApp** and **Directions**. These controls open the dialer, a chat without a prefilled message or directions to the recorded coordinates only after a tap. Phone numbers, addresses and location trust are visible independently of an embedded map. Pending and rejected submissions have no contact actions.

### Register and correct a Shop

1. Choose **Register shop** at `/field`. Enter a name and phone including `+` and the country code. Continue to the optional address and required reference location. On Android, deny location access, then retry and inspect the reported accuracy. Try a manual pin on a configured native build. On web, enter both decimal coordinates.
2. Submit and check **Shop submitted**, then **View submission**. The Shop is pending until the Admin decides. To test a lost response, interrupt the acknowledgement in a separate run. Try **Back**, then **Stay here** and **Submit** again. Verify one Shop in **My Submissions**. The draft and retry ID remain in memory only while the form is open. If you choose **Leave anyway**, check **My Submissions** before registering the Shop again.
3. Reject that Shop with a reason in a separate Admin session. Open the Salesman’s bell and choose **View shop** on the rejection notice. Check the reason, choose **Correct details**, change the phone and **Save changes**. The same Shop stays rejected until you choose **Resubmit shop**. Check for pending approval and a cleared rejection reason.
4. Approve the same Shop as Admin. Open the approval notice as the Salesman and verify the corrected phone and contact actions. **Back** returns to the inbox without marking the notice as read. The Shop should now appear in **Available Shops** for a second Salesman. An archived Shop is unavailable.

Run `npm test -- --runInBand FieldShopDetail FieldShops WizardShopFlow` from `client` to check the guarded routes, location capture, retries, correction and external links without launching other apps. Verify GPS accuracy, real link handlers and signed map tiles separately on Android hardware.

## Explore Shops by area

Use a [configured native build](#android-shop-maps) and the [Shop map API](../server/README.md#shop-map) with synthetic Shops. Place an approved Shop outside the first list page but inside the same geographic area.

1. Open **Shops** as Admin or **Available Shops** as a Salesman. Scroll down, then tap **Map**. The first view fits the current directory page. The app searches the visible area for matching Shops across all pages. Opening the map does not request the phone’s location.
2. Tap a numbered pin, swipe the cards or use **Next shop** and **Previous shop**. The pin and selected card stay in sync. If two Shops share a coordinate, use the cards to reach each one. Open a card and return with Back. Check the selected Shop and the map position.
3. Pan or zoom. Results stay tied to the previous area until you choose **Search this area**. Try a name prefix and, as Admin, the approval and archive filters. If only 50 results are shown and more match, zoom in or refine the search. Use **Fit shops** to frame the results.
4. Tap **Recenter map to my location**. Only this map action requests a current foreground fix. Deny permission and check that the prior area remains usable. Allow a simulated fix and confirm the new area loads without changing any Shop reference or Visit evidence.
5. Return with **Grid** as Admin or **List** as Salesman. An unchanged directory keeps its page and scroll position. Interrupt a map refresh and check the saved-data or retry message. Confirm that **My Submissions** and web directories have no embedded map.

Run `npm test -- --runInBand ShopExplorer ShopMap FieldShops` from `client`. Verify real tile access and location accuracy on a signed physical device separately.

## Android shop maps

Set `GOOGLE_MAPS_ANDROID_API_KEY` in `client/.env.local` for a local Android build or in the release build environment. Use a key restricted to the Maps SDK for Android, the Android package name, and the signing certificate SHA-1 for the installed build. Follow the [Expo SDK 56 Maps setup](https://docs.expo.dev/versions/v56.0.0/sdk/map-view/) for provider configuration. Never commit the key or place it in an `EXPO_PUBLIC_` variable. Android packages contain the key, so provider restrictions are essential.

After adding, rotating or removing a key, run `npx expo prebuild --platform android` from this directory, then rebuild and reinstall with `npm run android`. Restarting Metro alone cannot update the installed manifest. The build exposes only a boolean to JavaScript and enables embedded maps when the generated manifest matches the configured key.

A local build without the key shows a configuration error on Shops, Shop details and the location form. Current location, manual coordinates and Open in Maps remain independent. Web has no embedded maps. iOS uses Apple Maps.

Before distributing an Android release, build with the release key and verify map tiles, the Shops map toggle, Shop detail preview and pin placement on the signed build. The local configuration check cannot verify provider authorization.
