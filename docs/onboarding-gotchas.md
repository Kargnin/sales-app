# Local onboarding and form checks

Revalidated 17 December 2026 against the FND-03 implementation. Use the [execution plan](./audit/2026-08-31/final-implementation-plan.md) for scope. This guide covers the current HTTP client, local server and isolated Firebase emulators.

## Run locally

1. Use Node.js 24.12 or newer and JDK 21 or newer. Run `npm ci` from the repository root. Keep existing local environment files private.
2. Set `server/.env` from the [server example](../server/.env.example). Use `GCLOUD_PROJECT=demo-sales-app`, `FIRESTORE_EMULATOR_HOST=127.0.0.1:18180` and `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:19089`. The [server config](../server/src/config.ts) rejects a demo project without both loopback hosts or a live project with emulator hosts. Provide separate random values for `JWT_SECRET`, `JWT_REFRESH_SECRET` and `ORDER_LINK_SECRET`. The last needs at least 32 characters.
3. Set `PUBLIC_APP_ORIGIN` to the Retailer web origin without a path. Set `CORS_ORIGIN` to the actual Expo web origin for browser testing. For example, use `http://localhost:8081` when Expo serves web there. The example's default CORS port is 5173. Restart the server after changes.
4. Set `EXPO_PUBLIC_API_URL` in `client/.env` to the API origin **without** `/api`. Auth uses `/auth/…` and business endpoints use `/api/…`. The [Android emulator example](../client/.env.example) uses `http://10.0.2.2:3001`. Use `http://localhost:3001` for a browser on the server machine. Never put a server secret in the client.
5. From the root, run each of these in a separate terminal. Leave the emulators running during an API restart. A new emulator session starts empty.

```sh
npm run emulators --workspace=server
npm run dev:server
npm run start --workspace=client
```

Check `http://localhost:3001/api/health` on the host. Open web or Android from Expo. Use synthetic data only. Current forms read and write through the API. [Firestore rules](../firestore.rules) deny client writes and lists. Only the [isolated emulator checks](../server/README.md#firebase-product-read-contract) exercise the session grant for active Product details. Keep hosted reads locked until FND-05 verifies the live exchange. The Admin SDK requires separate server authorization. The [Product decoder](../client/src/lib/productSnapshot.ts) has fixture coverage only.

## Reproduce the main flows

1. **Register.** Choose **Create an account** and enter a business name, unique username, test email and password of at least eight characters. The current sign-in path uses server tokens. Better Auth with Google and Apple belongs to FND-05.
2. **Create and edit a Product.** Open Catalog, add a unique name and enter `125.5`. Confirm the detail shows ₹125.50. Entering `0` or `125.555` must leave the form open. The [Product form](../client/src/features/products/ProductForm.tsx) validates text with the [shared schema](../packages/shared/src/schemas/product.schemas.ts). Preserve the exact decimal string through the API. A decimal keypad alone does not validate an amount.
3. **Handle a conflict.** Open the same Product for editing in two independent sessions. Save one, then save the other. The second edit sends its original `expectedVersion`. A 409 leaves the edited values available until discarded. [useSaveProduct](../client/src/hooks/queries/useProduct.ts) refreshes the scoped query. Discard and reopen to review the current version.
4. **Register a Shop.** Enter a name and a phone in the form `+919876543210`. The address is optional. Leave a coordinate blank and try to submit. No request should be sent. Enter both coordinates and submit. The [Shop form](../client/src/features/shops/shop-form.ts) validates text before converting to numbers, so an explicit zero is valid. Web uses manual coordinates. A native map tap is also manual. Only a fresh native device reading carries device accuracy and provenance. The server decides trust.
5. **Interrupt the connection.** While signed in, stop only the API and reload the app. The [root layout](../client/app/_layout.tsx) should show **Can’t verify your session** and hide private screens. Restart the API and choose **Try again**. The saved credentials allow a fresh identity check. Sign out and verify the previous account's private results no longer appear.

## When a form fails

- [requestJson](../client/src/lib/http.ts) parses the success schema or the shared error envelope before returning data. An invalid payload cannot produce a success screen. [setApiErrors](../client/src/lib/apiClient.ts) preserves dotted field paths and maps `_form` to the React Hook Form root error. Render both field and form errors.
- The [Shop wizard](../client/src/components/shared/Wizard.tsx) validates each step, preserves current values on Back and returns to the step owning a server field error. Finish by parsing the combined form and waiting for the saved entity ID. Wizard state lives in memory.
- [useEditGuard](../client/src/hooks/useEditGuard.tsx) requires `onSave` to return a boolean. A failed save keeps the confirmation open. The guard dispatches any blocked navigation action after successful save or discard.
- The [session store](../client/src/stores/authStore.ts) shares one in-flight refresh per session. A refresh rejected with HTTP 401 clears identity, stored credentials and Query data. A network error or 403 alone must not force sign-out. Navigation is gated during hydration. The Salesman landing screen is a placeholder until the Admin gate passes.
- Scope private query keys by Tenant and User with [usePrivateKey](../client/src/hooks/usePrivateKey.ts). Refresh the appropriate list and detail after an acknowledged write. The [Query client](../client/src/lib/queryClient.ts) does not queue writes for reconnect. Never describe an in-memory draft or cached view as a submitted Order.

## Run regression checks

Stop the development emulators before running the isolated server checks. They use the same ports. See [server setup](../server/README.md) for the compiled health and shutdown check.

```sh
npm run typecheck
npm run test:shared
npm run test --workspace=client -- --ci --runInBand
npm run build --workspace=server
npm run test:emulator --workspace=server
npm run test:compiled --workspace=server
(cd client && npx expo export --platform android)
(cd client && npx expo export --platform web)
```

The [server transport tests](../server/src/__tests__/transport.test.ts) exercise error redaction, permissions on invitation inputs and pagination against emulators. [Session tests](../client/src/__tests__/lib/session.test.ts) exercise credentials, races and cache clearing with controlled responses. [Catalog](../client/src/__tests__/features/CatalogAndDashboard.test.tsx) and [Shop](../client/src/__tests__/features/WizardShopFlow.test.tsx) tests cover form behavior. Bundling does not establish device or hosted provider acceptance.
