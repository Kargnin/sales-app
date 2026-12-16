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
- [Firestore rules](../firestore.rules) deny client access by default. The emulator tests cover unauthenticated reads, authenticated private reads and direct client writes. New read projections require explicit authorization and tests.
- Keep [composite indexes](../firestore.indexes.json) aligned with queries. The [Firestore emulator](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production) does not enforce production indexes. Confirm queries and contention in a protected hosted environment before release.
- For a hosted server use an explicit `GCLOUD_PROJECT`, application default credentials and the least privilege needed by the server. Keep emulator host variables unset. Never store service account keys in the client or source control.
