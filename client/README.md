# Sales client development

Use Node.js 24.12 or newer. Run `npm ci` in the repository root and start the [local API and Firebase emulators](../server/README.md#run-locally). Use a development build of the Expo SDK 56 client.

Copy [the client environment example](.env.example) to `client/.env.local` for local testing. Set `EXPO_PUBLIC_API_URL` to the reachable API origin including the port, without `/api`. Android Emulator uses `http://10.0.2.2:3001` for the host. For a USB-connected Android device, `adb reverse tcp:3001 tcp:3001` allows `http://127.0.0.1:3001`. On web, use the local host API and set the server's `CORS_ORIGIN` to match the web app origin. Use HTTPS for deployed servers. Never put credentials in public environment variables.

Start Metro from this directory with `npm start`. Restart Metro after changing public environment values and rebuild exported bundles. Run `npm run typecheck` and `npm test -- --runInBand` here for client checks.

## Session checks

Sign in against a local test account. Stop the API and restart the app while keeping the emulator database running. The app must show the connection prompt and keep private views hidden. Restart the API, then choose **Try again**. The original account should reopen. Sign out and sign in with another tenant to verify that its Team page only shows the new tenant's Admin and Salesmen.

## Android shop maps

Set `GOOGLE_MAPS_ANDROID_API_KEY` in `client/.env.local` for a local Android build or in the release build environment. Use a key restricted to the Maps SDK for Android, the Android package name, and the signing certificate SHA-1 for the installed build. Follow the [Expo SDK 56 Maps setup](https://docs.expo.dev/versions/v56.0.0/sdk/map-view/) for provider configuration. Never commit the key or place it in an `EXPO_PUBLIC_` variable. Android packages contain the key, so provider restrictions are essential.

After adding, rotating or removing a key, run `npx expo prebuild --platform android` from this directory, then rebuild and reinstall with `npm run android`. Restarting Metro alone cannot update the installed manifest. The build exposes only a boolean to JavaScript and enables embedded maps when the generated manifest matches the configured key.

A local build without the key shows a configuration error on Shops, Shop details and the location form. Current location, manual coordinates and Open in Maps remain independent. Web has no embedded maps. iOS uses Apple Maps.

Before distributing an Android release, build with the release key and verify map tiles, the Shops map toggle, Shop detail preview and pin placement on the signed build. The local configuration check cannot verify provider authorization.
