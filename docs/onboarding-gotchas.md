# Local onboarding and form checks

Revalidated 17 December 2026 for FND-05 and the FND-06 storage setup. Sign in with Google or Apple through Better Auth. The Firebase emulators provide database and read-session checks. They do not provide Google or Apple accounts.

## Verify without live credentials

Use Node.js 24.12 or newer and JDK 21 or newer. Run `npm ci` at the repository root. Start Docker for the storage test. Stop development emulators before the test runs. Both use ports 18180 and 19089.

```sh
npm run typecheck
npm run test:shared
npm run test --workspace=client -- --ci --runInBand
npm run build --workspace=server
npm run test:emulator --workspace=server
npm run test:storage --workspace=server
npm run test:compiled --workspace=server
(cd client && npx expo export --platform android)
(cd client && npx expo export --platform web)
```

The [test provider helper](../server/src/__tests__/helpers/providers.ts) controls external code exchanges in tests only. Better Auth handles sessions and cookies against Firestore. The [auth tests](../server/src/__tests__/auth.test.ts) exercise both providers, cancellation, recovery and rejected sign-ins. [Invitations](../server/src/__tests__/invitations.test.ts) cover the intended recipient, expiry, revocation, replacement and concurrent use. [Firebase exchange tests](../server/src/__tests__/firebase-exchange.test.ts) read a Product with the SDK, then verify denial after sign-out, expiry, deactivation and Tenant closure, including refreshed Firebase credentials.

To repeat the client checks alone, run `npm run test --workspace=client -- --ci --runInBand SessionFlow session.test provider.test firebaseReads`. The tests use controlled results. Live OAuth and signed device builds need separate release checks.

## Configure an interactive run

1. Follow [server setup](../server/README.md#provider-setup) and [client setup](../client/README.md#configure-development-and-sign-in). Keep `server/.env` and `client/.env.local` private. Use `demo-sales-app` for local fixtures. Configure both emulator hosts on both sides. Only the server receives provider credentials, `BETTER_AUTH_SECRET` and `ORDER_LINK_SECRET`. Use independent random secrets of at least 32 characters.
2. Match `EXPO_PUBLIC_API_URL` to the browser-reachable `BETTER_AUTH_URL` without a path. Set `PUBLIC_APP_ORIGIN` to the exact web origin used for cookies, invitations and Order links. Register the Google and Apple return paths `/api/auth/callback/google` and `/api/auth/callback/apple` on the API origin. Apple needs registered HTTPS callbacks. For USB Android testing with local Google OAuth, [forward all three ports](../client/README.md#configure-development-and-sign-in) and use `http://localhost:3001` for both API settings.
3. Start the [local photo store](../server/README.md#private-visit-photos) with the server-only `VISIT_S3_*` configuration and synthetic photos. Run `npm run emulators --workspace=server` and `npm run dev:server` in separate terminals. Check `http://localhost:3001/api/health` on the host. Run `npm run web --workspace=client` for web. Native testing uses a development or release build with app ID `com.bmstudio.salesapp` and scheme `bmstudiosales`. Rebuild any installation with the previous app ID or scheme. Better Auth returns to `bmstudiosales://auth/callback` or the web app’s `/auth/callback`.
4. Keep hosted direct reads denied until the live provider checks at REL-01. For local Product checks, use both emulators. A server-confirmed active member obtains an in-memory Firebase grant for the [active Product projection](../server/README.md#firebase-product-read-contract). Product lists and business writes use the API.

## Check a configured app

1. **Sign in and register.** Choose **Continue with Google** or **Continue with Apple**. Cancel and retry. A new verified identity without a membership sees **Create your business**. Enter a business name, unique username and optional phone. Choose **Create business**. The first User is the sole Admin. Sign out and return with the same provider account to recover the same business. There is no app password or local reset.
2. **Invite another account.** Under Team, enter the recipient’s verified provider email. Choose **Create invitation link** and **Copy invitation link**. Open the complete link in a separate test browser profile. Sign in with the invited account and choose **Accept invitation** after entering a username. The link expires after seven days. Replacing, revoking or accepting it invalidates it. A directly added profile instead shows **Awaiting first sign-in** until that verified account signs in.
3. **Check account changes.** In two tabs sharing a browser session, change the signed-in account in one while the other is registering or editing. The stale tab must never submit under the new identity or sign it out. The [session store](../client/src/stores/authStore.ts) supplies the expected User ID for protected requests. Only the server session grants access.
4. **Create and edit a Product.** Open Catalog, add a unique name and enter `125.5`. Confirm the detail shows ₹125.50. Entering `0` or `125.555` must leave the form open. The [Product form](../client/src/features/products/ProductForm.tsx) validates text with the [shared schema](../packages/shared/src/schemas/product.schemas.ts). Preserve the exact decimal string through the API. A decimal keypad alone does not validate an amount.
5. **Handle a conflict.** Open the same Product for editing in two independent sessions. Save one, then save the other. The second edit sends its original `expectedVersion`. A 409 leaves the edited values available until discarded. [useSaveProduct](../client/src/hooks/queries/useProduct.ts) refreshes the scoped query. Discard and reopen to review the current version.
6. **Register a Shop.** Enter a name and a phone in the form `+919876543210`. The address is optional. Leave a coordinate blank and try to submit. No request should be sent. Enter both coordinates and submit. The [Shop form](../client/src/features/shops/shop-form.ts) validates text before converting to numbers, so an explicit zero is valid. Web uses manual coordinates. A native map tap is also manual. Only a fresh native device reading carries device accuracy and provenance. The server decides trust.
7. **Interrupt the connection.** While signed in, stop only the API and reload the app. The [root layout](../client/app/_layout.tsx) should show **Can’t verify your session** and hide private screens. Restart the API and choose **Try again**. The saved provider session allows a fresh identity check. Sign out and verify the previous account’s private results no longer appear. If sign-out cannot be confirmed, reconnect and retry before leaving a shared device.

## When a form fails

- [requestJson](../client/src/lib/http.ts) parses the success schema or the shared error envelope before returning data. An invalid payload cannot produce a success screen. [setApiErrors](../client/src/lib/apiClient.ts) preserves dotted field paths and maps `_form` to the React Hook Form root error. Render both field and form errors.
- The [Shop wizard](../client/src/components/shared/Wizard.tsx) validates each step, preserves current values on Back and returns to the step owning a server field error. Finish by parsing the combined form and waiting for the saved entity ID. Wizard state lives in memory.
- [useEditGuard](../client/src/hooks/useEditGuard.tsx) requires `onSave` to return a boolean. A failed save keeps the confirmation open. The guard dispatches any blocked navigation action after successful save or discard.
- The [Firebase reader](../client/src/lib/firebaseReads.ts) fetches one active Product by ID. A denial can mean an archived or missing Product. Recheck membership before treating it as session loss. A network interruption cannot authorize private screens or revoke a provider account.
- Scope private query keys by Tenant and User with [usePrivateKey](../client/src/hooks/usePrivateKey.ts). Refresh the appropriate list and detail after an acknowledged write. The [Query client](../client/src/lib/queryClient.ts) does not queue writes for reconnect. An in-memory draft or cached view cannot establish successful submission.
