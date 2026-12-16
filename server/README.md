# Sales server development

Use Node.js 24.12 or newer and JDK 21 or newer on your PATH. From the repository root, run `npm ci` to install the pinned Firebase CLI, Firebase Admin SDK and workspaces. The first test run downloads the Firestore emulator. Local tests need no Firebase account or service credentials.

## Run the checks

```sh
npm run typecheck
npm run build --workspace=server
npm run test:emulator --workspace=server
npm run test:compiled --workspace=server
```

Each test command starts Firestore and Auth under `demo-sales-app`, runs the checks and shuts the emulators down. Starting again gives an empty database. Tests create fresh synthetic fixtures. There is no command that resets or seeds a hosted project.

`npm run test:server` runs the same emulator suite. Both locally and in CI a missing emulator fails the run. The compiled check launches the built server on an ephemeral port, fetches its health endpoint and tests both SIGINT and SIGTERM shutdown.

For focused tests, use the same isolated environment. For example, run this from the server directory.

```sh
npm exec -- firebase emulators:exec --project demo-sales-app --only firestore,auth "npm exec -- vitest run auth.test.ts firebase-exchange.test.ts firestore-rules.test.ts"
```

## Run locally

Use [the environment example](.env.example) for `server/.env`. Set separate random values of at least 32 characters for `BETTER_AUTH_SECRET` and `ORDER_LINK_SECRET`. Configure both providers below. These secrets belong only on the server. The automated checks supply their own isolated configuration and intercept the providers’ code exchanges in tests.

1. Run `npm run emulators --workspace=server` from the repository root.
2. In another terminal run `npm run dev:server`. The health endpoint is `GET /api/health` on port 3001 by default.
3. Stop the development emulators before running the automated checks. Both use the loopback ports configured in [firebase.json](../firebase.json), including 18180 for Firestore and 19089 for Auth.

## Provider setup

Use one configuration per environment. `PUBLIC_APP_ORIGIN` is the web origin for Admin, invitation and Retailer links. `BETTER_AUTH_URL` is the externally reachable API origin. Include the scheme and port, without a path. Use HTTPS in production and keep web and API on the same site so browsers send the session cookie. Web requests include credentials.

- Register the [Google web client](https://better-auth.com/docs/authentication/google) with redirect URI `${BETTER_AUTH_URL}/api/auth/callback/google`. Supply its client ID and secret.
- Configure the [Apple Services ID](https://better-auth.com/docs/authentication/apple) for the primary App ID and the HTTPS return URL `${BETTER_AUTH_URL}/api/auth/callback/apple`. Apple requires a registered domain for real callbacks. Put the Services ID in `APPLE_CLIENT_ID`. Use the Team ID, key ID and private signing key to generate the ES256 client secret in a secure environment. Store the result in `APPLE_CLIENT_SECRET` and rotate before expiry, at most six months. Keep the signing key out of the app and repository.
- Both platforms use the provider browser flow. Set `callbackURL` and `errorCallbackURL` to `${PUBLIC_APP_ORIGIN}/auth/callback` on web or `bmstudiosales://auth/callback` in the [Expo development or release build](https://better-auth.com/docs/integrations/expo). Keep query strings, callback URLs carrying cookies, request bodies and headers out of proxy logs and analytics.
- Better Auth checks fresh provider verification on each sign-in. Recovery requires the linked provider and the same verified email. A new verified identity gets `403 MEMBERSHIP_REQUIRED` from `GET /api/users/me` until signup, invitation acceptance or direct activation. A reserved email maps to a stable UUID through `identityIds/{emailHash}`. The reservation alone grants no access.
- After identifying the signed-in User, send `X-Expected-User` with that User’s ID on protected requests and sign-out. If another browser tab switches the cookie to a different account, a mismatch returns `401` before the action or cookie change. The header never grants access.

## Database boundary

- The API uses the Firebase Admin SDK. Its server credentials bypass Security Rules, so every server command must validate the actor, active membership and Tenant scope.
- [Firestore rules](../firestore.rules) deny client writes, collection queries and every read except the active Product projection below. New read projections require explicit authorization and tests.
- Keep [composite indexes](../firestore.indexes.json) aligned with queries. The [Firestore emulator](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production) does not enforce production indexes. Confirm queries and contention in a protected hosted environment before release.
- For a hosted server use an explicit `GCLOUD_PROJECT`, application default credentials and the least privilege needed by the server. Keep emulator host variables unset. Never store service account keys in the client or source control.

### Firebase Product read contract

An active Admin or Salesman can get a single `tenants/{tenantId}/activeProducts/{id}` document by ID. The [Product routes](src/routes/products.routes.ts) publish exactly the shared `productSchema` response in the same transaction as the private catalog entry. Keep `nameKey` private. When ADM-05 adds archival and restore, delete the projection on archive and republish it on restore in the same transaction. Archived detail stays behind the Admin API. No composite index is needed for this read.

A signed-in member posts an empty object to `/auth/firebase-token`. The server checks the [Better Auth session](src/auth.ts) and active membership, then issues a [Firebase custom token](https://firebase.google.com/docs/auth/admin/create-custom-tokens) for the Better Auth User UUID. Grant the hosted runtime signing permission only on the intended service account. The token carries `sid`, `tenantId`, `role` and `tokenVersion`. Each allowed read checks three private documents.

- `sessions/{sid}` must belong to the UID and contain a nonempty token and an unexpired Firestore timestamp. The [Firestore adapter](https://github.com/yultyyev/better-auth-firestore) owns these documents. Sign-out waits for session deletion.
- `memberships/{uid}` must be active, have completed activation and match the UID, Tenant, role and version. Deactivation revokes the member’s sessions transactionally.
- `tenants/{tenantId}` must be active with the designated Admin matching the Admin role. Closing and closed Tenants cannot receive grants or perform normal actions. FND-08 owns the grace-period cancellation command. That command must authenticate the provider session, recheck it with `checkSession` in the transaction, verify the designated active Admin and enforce the 30-day deadline without reopening normal access.

The focused tests above exercise Google and Apple callbacks, cancellation, provider recovery, SDK Product reads and access denial after session or membership changes, including after Firebase refresh. REL-01 still requires hosted provider, device, rules and signing checks.
