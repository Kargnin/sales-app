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
npm exec -- firebase emulators:exec --project demo-sales-app --only firestore,auth "npm exec -- vitest run firestore-rules.test.ts"
```

## Run locally

Use the variables in [the environment example](.env.example) in your local `server/.env`. Set separate random values for `JWT_SECRET`, `JWT_REFRESH_SECRET` and `ORDER_LINK_SECRET` (at least 32 characters). Set `PUBLIC_APP_ORIGIN` to the Retailer web origin, including the scheme and port with no path. Production requires HTTPS. Keep existing secrets and other local project settings private.

1. Run `npm run emulators --workspace=server` from the repository root.
2. In another terminal run `npm run dev:server`. The health endpoint is `GET /api/health` on port 3001 by default.
3. Stop the development emulators before running the automated checks. Both use the loopback ports configured in [firebase.json](../firebase.json), including 18180 for Firestore and 19089 for Auth.

## Database boundary

- The API uses the Firebase Admin SDK. Its server credentials bypass Security Rules, so every server command must validate the actor, active membership and Tenant scope.
- [Firestore rules](../firestore.rules) deny client writes, collection queries and every read except the active Product projection below. New read projections require explicit authorization and tests.
- Keep [composite indexes](../firestore.indexes.json) aligned with queries. The [Firestore emulator](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production) does not enforce production indexes. Confirm queries and contention in a protected hosted environment before release.
- For a hosted server use an explicit `GCLOUD_PROJECT`, application default credentials and the least privilege needed by the server. Keep emulator host variables unset. Never store service account keys in the client or source control.

### Firebase Product read contract

An active Admin or Salesman can get a single `tenants/{tenantId}/activeProducts/{id}` document by ID. The [Product routes](src/routes/products.routes.ts) publish exactly the shared `productSchema` response in the same transaction as the private catalog entry. Keep `nameKey` private. When ADM-05 adds archival and restore, delete the projection on archive and republish it on restore in the same transaction. Archived detail stays behind the Admin API. No composite index is needed for this read.

The [rules tests](src/__tests__/firestore-rules.test.ts) use synthetic Better Auth session documents and Firebase Auth emulator credentials. Run the focused test above to check create and edit, both roles, Tenant isolation, session expiry and revocation, and rejection of private fields, lists and writes. FND-04 does not issue grants from the app.

For FND-05, use [Better Auth UUID generation](https://better-auth.com/docs/concepts/database#uuids) and the [Firestore adapter](https://github.com/yultyyev/better-auth-firestore) with its default field and collection names. Set the Firebase UID to the Better Auth User ID used by `memberships/{uid}`. Exchange a [live session](https://better-auth.com/docs/concepts/session-management) for a [custom token](https://firebase.google.com/docs/auth/admin/create-custom-tokens) carrying `sid` (session ID), `tenantId`, `role` and membership `tokenVersion`. Keep session credentials out of claims. Each allowed read checks three private documents.

- `sessions/{sid}` must belong to the UID and contain a nonempty token and an unexpired Firestore `expiresAt` timestamp. Delete the session on revocation.
- `memberships/{uid}` must be active and match the UID, Tenant, role and version.
- `tenants/{tenantId}` must be active with the designated Admin matching the Admin role.

On 17 December 2026 a separate local emulator check used Better Auth 1.7.30, better-auth-firestore 1.3.6 and Firebase JS 13.5.1. A synthetic user and session created through Better Auth produced the expected document. SDK reads succeeded before and after a token refresh. Deleting that session through Better Auth denied both existing and refreshed Firebase credentials. Recheck with the integrated provider and app flows in FND-05 and hosted rules in REL-01.
