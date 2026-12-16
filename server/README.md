# Sales server development

Use Node.js 24.12 or newer and JDK 21 or newer on your PATH. From the repository root, run `npm ci` to install the pinned Firebase CLI, Firebase Admin SDK and workspaces. The first test run downloads the Firestore emulator. Local tests need no Firebase account or service credentials.

## Run the checks

```sh
npm run typecheck
npm run build --workspace=server
npm run test:emulator --workspace=server
npm run test:storage --workspace=server
npm run test:compiled --workspace=server
```

The emulator and compiled checks start Firestore and Auth under `demo-sales-app` and shut both down afterward. Starting again gives an empty database. Vitest injects an in-memory photo store. The separate storage check requires Docker. It starts a pinned [S3Mock](https://github.com/adobe/S3Mock/tree/5.2.3) container on an ephemeral loopback port, verifies retry, persistence across restart, deletion and versioning safeguards, then removes the container and temporary volume. All three checks use synthetic fixtures only.

`npm run test:server` runs the same emulator suite. Both locally and in CI a missing emulator fails the run. The compiled check launches the built server on an ephemeral port, fetches its health endpoint and tests both SIGINT and SIGTERM shutdown.

For focused tests, use the same isolated environment. For example, run this from the server directory.

```sh
npm exec -- firebase emulators:exec --project demo-sales-app --only firestore,auth "npm exec -- vitest run auth.test.ts firebase-exchange.test.ts firestore-rules.test.ts"
```

## Run locally

Use [the environment example](.env.example) for `server/.env`. Set separate random values of at least 32 characters for `BETTER_AUTH_SECRET` and `ORDER_LINK_SECRET`. Configure both providers below. These secrets belong only on the server. The automated checks supply their own isolated configuration and intercept the providers’ code exchanges in tests.

1. Start the local photo store below and run `npm run emulators --workspace=server` from the repository root.
2. In another terminal run `npm run dev:server`. The health endpoint is `GET /api/health` on port 3001 by default.
3. Stop the development emulators before running the automated checks. Both use the loopback ports configured in [firebase.json](../firebase.json), including 18180 for Firestore and 19089 for Auth.

## Private Visit photos

Use synthetic data only. S3Mock does not enforce access controls. Bind it to loopback and use the `VISIT_S3_*` values from [the example](.env.example).

```sh
docker run --detach --rm --name sales-visit-photos \
  --publish 127.0.0.1:19090:9090 --volume sales-visit-photos:/s3mockroot \
  --env COM_ADOBE_TESTING_S3MOCK_STORE_ROOT=/s3mockroot \
  --env COM_ADOBE_TESTING_S3MOCK_STORE_RETAIN_FILES_ON_EXIT=true \
  --env COM_ADOBE_TESTING_S3MOCK_STORE_INITIAL_BUCKETS=demo-visit-photos \
  adobe/s3mock:5.2.3@sha256:ab01a6946750f451ca215a47e91030695b260e4003b8a5a6201d25029b8fca92
```

Stop with `docker stop sales-visit-photos`. Repeating the command above reuses the named volume. Keep the Firestore and Auth emulators running while restarting the API and S3Mock to retain the corresponding Visit records and sessions.

The server accepts JPEGs up to 2 MiB and 2048 pixels on either axis. [Sharp](https://sharp.pixelplumbing.com/api-output/#keepmetadata) decodes the photo, applies camera orientation and re-encodes it without embedded metadata. Only the API can serve the result. Keep photos, object keys, request bodies and credentials out of logs.

For a hosted deployment, provide a dedicated private S3-compatible bucket with public access blocked, encryption at rest and versioning never enabled. Set the HTTPS endpoint origin, region, bucket and scoped server credentials explicitly. The server requires [conditional creation](https://docs.aws.amazon.com/AmazonS3/latest/API/API_PutObject.html), object reads, [permanent deletion](https://docs.aws.amazon.com/AmazonS3/latest/API/API_DeleteObject.html), bucket versioning checks and [absence checks](https://docs.aws.amazon.com/AmazonS3/latest/API/API_HeadObject.html). On S3 grant `s3:PutObject`, `s3:GetObject` and `s3:DeleteObject` on `visit-photos/*`, plus `s3:GetBucketVersioning` and `s3:ListBucket` on that bucket so a missing object returns 404. Denials and failed checks cannot acknowledge deletion. Disable automatic expiry because holds and review resolution control retention under [ADR 0004](../docs/adr/0004-governed-retention-and-erasure.md). Verify these settings, region, backup expiry and anonymous access denial before uploading real evidence.

### Upload and review

The [Visit photo API tests](src/__tests__/visit-photos.test.ts) demonstrate this flow on isolated fixtures. Every request requires a live session. Use the same `X-Expected-User` check as other private requests.

1. As a Salesman, capture and compress one live camera photo. Generate a UUID for this capture. Send the JPEG bytes to `PUT /api/visits/photo-uploads/{mediaId}` with `Content-Type: image/jpeg` and the URL-encoded query fields `shopId`, `source=live_camera` and `capturedAt` (UTC ISO timestamp). Keep the local URI on the device. After an interruption, retry with identical bytes, ID and metadata. Upload progress measures bytes sent. Only HTTP 200 with a valid [photo receipt](../packages/shared/src/schemas/visit.schemas.ts) acknowledges storage.
2. Submit `POST /api/visits` with a new UUID `submissionId`, `shopId`, optional `notes` and the receipt as `photo`. Keep this submission ID distinct from the upload’s `mediaId`. If the result is uncertain, retry the same Visit command with the same submission ID. If capture or upload failed, submit `photo` as `{"source":"missing","reason":"capture_failed"}` or use the applicable failure code from the shared schema. The server attaches an acknowledged photo once, in the same transaction as the Visit. The Shop, Tenant, Salesman and capture time must match. Declared gallery and file sources fail validation. JPEG bytes alone cannot authenticate the camera hardware. All current attempts require review until the full Visit evidence policy ships.
3. From a separate session, the Admin or the visiting Salesman can retrieve the saved JPEG through `GET /api/visits/{visitId}/photo`. This private URL works across sessions and requires fresh authorization on each request. The response forbids caching. No object key or download token appears in the Visit list.
4. To abandon a draft, abort transport and send `DELETE /api/visits/photo-uploads/{mediaId}`. Cancellation blocks attachment. For 24 hours, a marker scoped to the Tenant, Salesman and upload ID blocks delayed retries even during validation or after object removal. It contains only the cancellation state and expiry. Use a fresh ID for a new capture. A saved Visit photo cannot be cancelled.

### Cleanup and retention

The server reserves `tenants/{tenantId}/visitPhotos/{mediaId}` before writing to storage. Unattached uploads expire after 24 hours. Each running API process checks up to 50 due documents per minute using the [collection group index](../firestore.indexes.json). Cancellation of an in-flight write allows five minutes for storage to settle before removal. Failed removals stay marked for retry. Deploy the index and keep a worker process running to drain this queue.

Attachment removes the draft deadline. The [internal photo purge operation](src/services/visit-photo.service.ts) requires a final resolution at least one calendar year ago and checks for open review, dispute and legal hold. It blocks reads when removal starts, retries against the same object and records `photoPurgedAt` only after confirming absence. There is no public purge endpoint. FND-08 owns scheduling and coordination with hold changes and the rest of the retention workflow. ADM-10 owns the final review command and must record the resolution time once.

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

### Bounded list reads

All six authenticated lists accept `limit` (1–100, default 10). Request the first page without a cursor. Direct `page` jumps (1–100, default 1) cap skipped reads. For sequential navigation, pass the returned `pagination.nextCursor` as `cursor`, omit `page` and keep the same filters and limit. This also reaches page 101 and beyond. A null cursor ends the list. Changing the User, Tenant, list or filters requires a fresh first page. Invalid cursors return HTTP 400.

Each response includes `currentPage`, `limit`, `totalCount`, `totalPages` and `nextCursor` under `pagination`. Each page and its count share a read snapshot. Later pages reflect subsequent writes. The document ID breaks ties in the direction of the last sort field. The [emulator examples](src/__tests__/bounded-lists.test.ts) cover changes between pages.

Combine filters within a row. `search` matches a case-insensitive prefix. Date bounds are UTC ISO timestamps, with `from` inclusive and `until` exclusive. The server enforces role and Tenant visibility before pagination.

| GET path             | Filters                                                                                                                       | Sort                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `/api/shops`         | `search` by name, `approvalStatus`, `includeArchived`                                                                         | Name ascending                                                          |
| `/api/products`      | `search` by name, `includeArchived`                                                                                           | Name ascending                                                          |
| `/api/orders`        | `shopId`, `search` by snapshot Shop name, one `status` (fulfilment, Payment, Refund or `pending_collection`), `from`, `until` | Newest first. Search sorts by Shop name, then newest first              |
| `/api/visits`        | `shopId`, exact `shopName`, `salesmanId`, `reviewStatus`, `from`, `until`                                                     | Latest start first                                                      |
| `/api/users`         | `search` by username, `status`                                                                                                | Salesmen by username ascending. Admin and live invitations are separate |
| `/api/notifications` | `isRead`, `from`, `until`                                                                                                     | Recipient's newest first                                                |

The Shop list now excludes archived entries by default, as the Product list does. Admins can pass `includeArchived=true` on either list. Pending Collection matches Unpaid and Partially Paid.

Deploy the [composite indexes](../firestore.indexes.json) before hosted checks. The private Shop and Product documents use `nameKey`. Orders store `shopNameKey` and derived `statusKeys`, refreshed with balance or lifecycle changes. Order creation and cancellation also update exact decimal totals in `tenants/{tenantId}/revenue/{tenant-or-creatorId}` in the same transaction. The dashboard reads the `tenant` document for Admins and the Creator's document for Salesmen.

### Firebase Product read contract

An active Admin or Salesman can get a single `tenants/{tenantId}/activeProducts/{id}` document by ID. The [Product routes](src/routes/products.routes.ts) publish exactly the shared `productSchema` response in the same transaction as the private catalog entry. Keep `nameKey` private. When ADM-05 adds archival and restore, delete the projection on archive and republish it on restore in the same transaction. Archived detail stays behind the Admin API. No composite index is needed for this read.

A signed-in member posts an empty object to `/auth/firebase-token`. The server checks the [Better Auth session](src/auth.ts) and active membership, then issues a [Firebase custom token](https://firebase.google.com/docs/auth/admin/create-custom-tokens) for the Better Auth User UUID. Grant the hosted runtime signing permission only on the intended service account. The token carries `sid`, `tenantId`, `role` and `tokenVersion`. Each allowed read checks three private documents.

- `sessions/{sid}` must belong to the UID and contain a nonempty token and an unexpired Firestore timestamp. The [Firestore adapter](https://github.com/yultyyev/better-auth-firestore) owns these documents. Sign-out waits for session deletion.
- `memberships/{uid}` must be active, have completed activation and match the UID, Tenant, role and version. Deactivation revokes the member’s sessions transactionally.
- `tenants/{tenantId}` must be active with the designated Admin matching the Admin role. Closing and closed Tenants cannot receive grants or perform normal actions. FND-08 owns the grace-period cancellation command. That command must authenticate the provider session, recheck it with `checkSession` in the transaction, verify the designated active Admin and enforce the 30-day deadline without reopening normal access.

The focused tests above exercise Google and Apple callbacks, cancellation, provider recovery, SDK Product reads and access denial after session or membership changes, including after Firebase refresh. REL-01 still requires hosted provider, device, rules and signing checks.
