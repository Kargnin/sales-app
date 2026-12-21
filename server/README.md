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

`npm run test:server` runs the same emulator suite. Both locally and in CI a missing emulator fails the run. The compiled check verifies that a marked restore cannot serve HTTP until replay completes. It then launches the server on an ephemeral port, fetches its health endpoint and tests both SIGINT and SIGTERM shutdown.

For focused tests, use the same isolated environment. For example, run this from the server directory.

```sh
npm exec -- firebase emulators:exec --project demo-sales-app --only firestore,auth "npm exec -- vitest run auth.test.ts firebase-exchange.test.ts firestore-rules.test.ts"
```

### Admin browser acceptance

Install dependencies from the repository root so both the client and server are available. Run the following from that directory with ports 3001 and 8081 and the [emulator ports](../firebase.json) free. Install Chromium once per Playwright version. Linux CI adds `--with-deps` to install the browser's system libraries.

```sh
npm exec --no -- playwright install --only-shell chromium
npm run test:admin --workspace=server
```

The [browser runner](src/__tests__/helpers/browser.ts) builds a fresh Expo web export with a temporary Metro cache, starts the Express API and web app on loopback, then runs [six required Chromium journeys](src/__tests__/admin.browser.ts) against fresh Firestore and Auth emulators. Server CI runs these separately from the required database and Security Rules suite.

- Sign up with Google, sign out and recover the same Admin. Register and edit a Shop, verify the Maps URL, maintain the Product catalog, place a phone Order, preview its summary and copy the link twice. Check the unchanged deadline, start preparation, record and correct a Payment, then cancel and refund the Order.
- Repeat signup and recovery with Apple. Invite a Salesman who joins and submits Shops and a Visit through the authenticated API. Approve a Shop from the inbox, reject another, accept the Visit with missing evidence, revoke the Salesman's access and verify that an expired Admin session returns to sign-in.
- Open a fresh invitation at phone width, sign in with Google and join as a Salesman. Try Admin links for Dashboard, Team, Shop approvals and Visits. Recover from an interrupted session check and reconnect after going offline. Follow a Shop approval notification to the submission. Interrupt the request to mark it read, check that it stays unread, then retry. Edit a phone number in Me, go offline, reconnect and save. Revoke a second session and check that the current one still works. Sign out, sign in again and check that Admin deactivation ends access.
- Sign in as a colleague. Verify the personal Order total, accepted Visits and pending Shop count. Open the shortcuts and confirm that a previous team Refund filter clears. Open Visit and Order notices and confirm that marking them read waits for connectivity. Find a Shop another Salesman registered. Check search, a failed refresh and retry, approved Shop contact actions and the private submissions list. Filter rejected Shops, inspect the reason and verify that an archived Shop stays hidden and another Salesman's submission link is unavailable.
- Register a Shop as a Salesman. Check that an incomplete pin blocks submission and a lost response leaves the form available for retry. Verify that retrying returns the same pending Shop. Reject it as Admin, correct its phone number as the Salesman, resubmit it and approve it. Follow the approval notification and check the five events in the Admin review history.
- Keep the Admin and invited Salesman signed in separately. Register and approve a Shop. Start a Visit with missing evidence through the Salesman’s authenticated API session because capture requires the mobile app. Resume in the browser, recover a lost Order acknowledgement, copy the link twice and record a partial Payment. Accept the Visit as Admin, fulfil the Order through delivery and follow the Salesman’s notification to the updated Order. Physical Android acceptance remains separate.

The [provider fixtures](src/__tests__/helpers/providers.ts) simulate Google and Apple authorization and token exchanges. Better Auth creates the real local sessions. Tests intercept Maps and WhatsApp links locally and never launch a dialler. Use the separate storage check for JPEG persistence and REL-01 for live provider verification.

## Run locally

For the standard server, use [the environment example](.env.example) for `server/.env`. Set separate random values of at least 32 characters for `BETTER_AUTH_SECRET` and `ORDER_LINK_SECRET`. Configure both providers below. These secrets belong only on the server. The automated checks supply their own isolated configuration and intercept the providers’ code exchanges in tests.

1. Start the local photo store below and run `npm run emulators --workspace=server` from the repository root.
2. In another terminal run `npm run dev:server`. The health endpoint is `GET /api/health` on port 3001 by default.
3. Stop the development emulators before running the automated checks. Both use the loopback ports configured in [firebase.json](../firebase.json), including 18180 for Firestore and 19089 for Auth.

### Google on a local Android device

Use this profile for an interactive test with the Sales App Dev Google web client. Its registered return URL must be exactly `http://localhost:3001/api/auth/callback/google`. Keep `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the ignored `server/.env.google-dev.local` file. Keep this file on the server.

1. Start the local photo store below and run `npm run emulators --workspace=server`.
2. In a separate terminal at the repository root, run `npm run dev:google-local --workspace=server`. Check `http://localhost:3001/api/health`.
3. Follow the [Android USB steps](../client/README.md#google-only-usb-test). Use a designated test account. Google verification is real, so its identity data reaches the local emulators. Use synthetic business records.

The [launcher](src/google-local.ts) selects `AUTH_PROFILE=google-local`, binds the API to loopback, and supplies the local Firebase and S3Mock settings. It skips `server/.env`. Each launch generates fresh signing secrets. After restarting, sign in again and use new test Orders for link-sharing checks. The profile requires development mode, both local emulators for `demo-sales-app`, API origin `http://localhost:3001` and web origin `http://localhost:8081`. It omits Apple and its callback. Normal startup still requires both providers, including in production.

## Umami reporting

Leave `UMAMI_WEBSITE_ID` unset for local work and CI. For controlled REL-01 verification, use a dedicated Umami Cloud website matching the hostname of `PUBLIC_APP_ORIGIN`. Set its UUID only on the production-mode API server. Missing or invalid settings, demo projects and emulators disable reporting. The [collection API](https://docs.umami.is/docs/api/sending-stats) needs no account token. The release client must also opt in.

The [relay](src/routes/telemetry.routes.ts) accepts anonymous `POST /api/telemetry` requests so it can report sign-in failures. It accepts up to 2 KiB per request and 60 requests per minute per direct peer in each API process. A reverse proxy shares that budget across its clients. Check proxy limits before rollout. This endpoint grants no application access. Treat events as untrusted diagnostics.

The relay applies the [shared allowlist](../packages/shared/src/schemas/telemetry.schemas.ts) again. It sends a fixed root path, a fixed application User-Agent and a digest of the rotating random salt. Umami sees the relay’s network address. No client IP, cookies, referrer, authentication headers or browser identifiers are forwarded. Use the platform field for device breakdowns. [Error reports](https://github.com/umami-software/umami/blob/master/src/lib/errors/schema.ts) include a fresh event ID, relay receipt time, numeric release version and fixed classifications. JavaScript frames contain only a synthetic bundle name and bounded line and column numbers. Native reports have no symbols or stack.

The relay returns HTTP 204 only after Umami acknowledges collection. Disabled reporting, provider failure, bot rejection and a three-second timeout return HTTP 503. The API discards provider responses, never queues retries and keeps reports out of its request log. The [relay tests](src/__tests__/telemetry.test.ts) in the emulator suite intercept the serialized traffic. At REL-01, verify one synthetic outcome and one controlled error in the hosted dashboard, inspect redaction and match JavaScript positions against the privately archived source map for the exact build.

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
2. Submit `POST /api/visits` with a new UUID `submissionId`, `shopId`, `evidenceCapturedAt`, `readings` (zero to two current fixes), optional `notes` and the receipt as `photo`. Keep this submission ID distinct from the upload’s `mediaId`. If the result is uncertain, [check the start receipt](#salesman-visit-recovery) before retrying. If capture or upload failed, submit `photo` as `{"source":"missing","reason":"capture_failed"}` or use the applicable failure code from the shared schema. The server attaches an acknowledged photo once, in the same transaction as the Visit. The Shop, Tenant, Salesman and capture time must match. Declared gallery and file sources fail validation. JPEG bytes alone cannot authenticate the camera hardware.
3. From a separate session, the Admin or the visiting Salesman can retrieve the saved JPEG through `GET /api/visits/{visitId}/photo`. This private URL works across sessions and requires fresh authorization on each request. The response forbids caching. No object key or download token appears in the Visit list.
4. To abandon a draft, abort transport and send `DELETE /api/visits/photo-uploads/{mediaId}`. Cancellation blocks attachment. For 24 hours, a marker scoped to the Tenant, Salesman and upload ID blocks delayed retries even during validation or after object removal. It contains only the cancellation state and expiry. Use a fresh ID for a new capture. A saved Visit photo cannot be cancelled.

### Salesman Visit recovery

Run `npm run test:emulator --workspace=server` for the [field workflow](src/__tests__/field-visits.test.ts) and [Security Rules](src/__tests__/firestore-rules.test.ts). Use two active Salesmen in one synthetic Tenant.

1. Start a Visit and ignore the response. As the same Salesman, read `GET /api/visits/submissions/{submissionId}`. Open the returned `visitId` through `GET /api/visits/sessions/{visitId}`. An unknown submission, a different command or someone else's receipt gives `visitId: null`. A start may still be in flight. Only retry explicitly, with the original payload and submission ID.
2. Read `GET /api/visits/sessions?shopId={shopId}` from both accounts. The visitor sees their unfinished Session. The colleague sees only the visitor's display name and deadline under `visitor`. A competing start returns HTTP 409. Remove the Shop filter to page through your unfinished Sessions across Shops. Use `serverTime` and `expiresAt` to display time remaining.
3. Finish without an Order using `POST /api/visits/{visitId}/complete` and a fresh `submissionId`. If the response is lost, read the Session by ID. A `completed` Session or a non-null `lateCompletedAt` confirms a finish. A linked Order also has an `orderId`. If unfinished, retry only with the same ID and command. Never replay automatically on reconnect.
4. Repeat after expiry or [Admin force-close](#admin-visit-history-and-review). The original Salesman can still find the unfinished Session and submit late work once. The server keeps the original end time, sends the completion for review and leaves any newer visitor's lock intact.

Before hosted use, verify both [Visit indexes](../firestore.indexes.json) on `salesmanId`, `resolvedAt`, `readyForReview` and descending `startedAt`, with and without `shopId`. The API checks the live session and membership on every read. Direct Firebase access to the lock, Visit and receipt stays denied.

### Admin Visit history and review

Run `npm run test:emulator --workspace=server` to exercise [trusted capture and purge](src/__tests__/visit-evidence.test.ts), [Admin review, force-close and late submissions](src/__tests__/visit-review.test.ts) and [linked Order Holds](src/__tests__/order-lifecycle.test.ts). The demo uses synthetic sessions and JPEGs. Keep native location, camera, real provider and hosted index checks separate.

1. Start a Visit as a Salesman at an approved, unarchived Shop. The server snapshots the current reference revision, including trust at that moment. Only one Session can hold the Shop. The Tenant timeout at start sets the fixed deadline.
2. As Admin, open `GET /api/visits` and then `GET /api/visits/{visitId}`. The [detail contract](../packages/shared/src/schemas/visit-detail.schemas.ts) includes the original reference, readings, camera provenance, notes, outcome, available actions and any linked Order with its current Holds. For an attached photo, `photoDimensions` gives the stored JPEG width and height in pixels. It is `null` when the photo is unavailable or evidence purge has begun. Only the private photo endpoint delivers JPEG bytes. The list omits notes, raw evidence and media identifiers. Both reads resolve the Salesman's current display name or “Former Salesman” after offboarding.
3. For the automatic path, use a trusted reference and two precise, non-mocked High or Highest fixes at least three seconds apart. Both must report accuracy of 30 m or better, lie within 50 m of the reference and be no more than 50 m apart. Each fix and the live camera photo must be 0–60 seconds old at `evidenceCapturedAt`. A future evidence timestamp or out-of-window photo flags `invalid_capture_time`. Slow upload does not age a capture. A qualifying start is `pending_completion`. Any failed check flags `review_required`.
4. As the visiting Salesman, send a fresh `submissionId` to `POST /api/visits/{visitId}/complete` to finish without an Order, or submit an in-person Order with the Visit ID instead. The server accepts one finish. An on-time finish with qualifying evidence resolves as `auto_verified`. Otherwise the Admin can open `GET /api/visits?queue=review` and inspect the attempt. The queue excludes active Sessions and closed Sessions with no submitted finish.
5. To try the late path, start another Visit. As Admin send a new `submissionId` and a nonempty `reason` to `POST /api/visits/{visitId}/force-close`. Check the visiting Salesman's inbox, then start another Session at that Shop. Submit the first Salesman's late completion or Order. The first Session stays closed with its original end time and reason. The server records `lateCompletedAt`, adds `late_completion` and requires review even for qualifying evidence. A timeout follows the same late path. The newer Session keeps its lock.
6. As Admin send a fresh `submissionId`, `decision` (`accept` or `reject`) and `reason` to `POST /api/visits/{visitId}/review`. An Admin acceptance remains distinct from automatic verification. The [Order lifecycle](#order-lifecycle) removes only the Visit Review Hold, replacing it with an Order Review Hold for a rejected Visit on an open Order. The Visit and Order decisions use separate entity IDs in the inbox. Retry uncertain commands using the same submission ID and body.

### Cleanup and retention

The server reserves `tenants/{tenantId}/visitPhotos/{mediaId}` before writing to storage. Unattached uploads expire after 24 hours. Each running API process checks up to 50 due documents per minute using the [collection group index](../firestore.indexes.json). Cancellation of an in-flight write allows five minutes for storage to settle before removal. Failed removals stay marked for retry. Deploy the index and keep a worker process running to drain this queue.

Attachment removes the draft deadline. An unresolved attempt, including an expired or force-closed Session without a submitted finish, has no annual purge deadline. [Tenant erasure](retention-erasure.md) still applies at final closure. The [Session command](src/services/visit-session.service.ts) and [Admin decision](src/services/order.service.ts) call [the same scheduling helper](src/services/visit-photo.service.ts) in the transaction that first records automatic acceptance or final Admin resolution. The server sets `purgeAfter` one UTC calendar year after `resolvedAt`. Releasing an internal dispute or hold through `updateVisitRetention` preserves the deadline. Never pass client fields through to the retention helper. The [emulator tests](src/__tests__/retention-worker.test.ts) exercise these transitions.

**Proposed for owner review before production.** Treat free-text Visit notes as evidence that may contain personal or precise location information. Clear them at evidence purge while retaining the review reason.

The worker checks review status, resolution age, dispute and legal protection again before marking an attached object and Visit as `purging`. That transaction closes delivery and further hold changes. The same immutable object is retried until storage confirms absence. The worker replaces the Visit with its operational fields, review outcome and removal times, discarding free-text Visit notes, raw readings and capture metadata even if there was no photo. Store the raw capture on the private Visit document. Keep JPEG metadata in `visitPhotos` and bytes in the private bucket. No client purge endpoint exists.

## Retention operations and restore

Each running API process checks up to 25 due [retention jobs](src/services/retention-worker.ts) per minute. A transactional five-minute lease protects each attempt. A failed attempt leaves the job available after the lease. Full pages continue on the next pass. A blocked job waits until its known deadline or an hourly recheck. Releasing a dispute or hold wakes the responsible job without shortening the annual retention period. Only the matching claim can record completion. Receipts contain the operation, opaque Tenant and target identifiers and completion time. They live outside the erased Tenant and become eligible for cleanup after 35 days, up to 25 per pass.

Keep at least one process running. Deploy the [collection group indexes](../firestore.indexes.json) on `visitPhotos.cleanupAfter` and `tenantId` for Payments, Corrections and Refunds before hosted use. Monitor aggregate job counts, oldest due time, failed batches, overdue seals and storage failures. Investigate stalled progress after two lease periods. Keep identifiers, legal records, byte contents and object keys out of diagnostics. See the [Tenant erasure inventory and legal seal procedure](retention-erasure.md).

### Proposed production recovery limits

These are maximum periods to approve, configure and verify at REL-01. This repository does not provision hosted backups.

| Copy                                                    | Maximum age                      |
| ------------------------------------------------------- | -------------------------------- |
| Firestore point-in-time recovery                        | 7 days                           |
| Firestore backups and restricted restore staging copies | 30 days from the source snapshot |
| Current purge receipts                                  | Cleanup starts at 35 days        |

Do not copy Visit objects into a backup or enable bucket versioning. Protect the latest authoritative receipt ledger, private seals and outstanding jobs independently of the snapshot being restored. Refresh this recovery information at cutover under restricted operator access. Never infer completeness from the old backup. If current state is unavailable, keep the restore offline.

### Offline recovery procedure

1. Stop API processes and workers, block inbound traffic and deny all client Firestore reads and writes on the recovery target. Use a separate, isolated target and scoped credentials. Record the snapshot time in UTC. Reject snapshots over 30 days old.
2. Before connecting any API, create `retentionControl/restore` on the target with `snapshotAt` as an ISO UTC timestamp and integer `receiptCount` and `sealCount` from the **current authoritative source**. A marked database fails the startup check. The marker cannot protect processes already running or detect an unstaged restore.
3. Replace the snapshot's `retentionReceipts`, `sealedRecords`, `retentionJobs` and `documensoPurgeRequests` with the complete current collections. Verify identifiers, contents and counts against the protected source. Reconcile in-progress erasures, revoked sessions, offboarding, closures, disputes, legal obligations and pending holds with the latest state. Reconcile current signing reservations before any new requests so the restore cannot duplicate an envelope. Do not continue with gaps, stale approvals or inconsistent storage handles.
4. Verify the target project, Firebase Auth and private object store before running `node dist/replay-retention.js` from the built server directory. This command performs irreversible cleanup. Only the offline operator runs it. It checks the snapshot age and both counts, then replays completed operations in pages. A failure leaves the restore locked. Correct the cause, revalidate the source and rerun. Never clear the marker by hand.
5. After exit code zero, verify the marker is gone. Keep traffic and direct reads blocked while checking access revocations, current seal and expiry jobs, pending work, removed bytes and evidence summaries. Prove that sealed records are unreachable. Reopen only after the checks pass and production rules are back in force. Retire staging copies within the original age limit.

Use the synthetic emulator tests and compiled checks above for local rehearsal. Hosted storage, backup expiry, protected ledger recovery, IAM and restore drills remain release gates.

## Provider setup

Use one configuration per environment. `PUBLIC_APP_ORIGIN` is the web origin for Admin, invitation and Retailer links. `BETTER_AUTH_URL` is the externally reachable API origin. Include the scheme and port, without a path. Use HTTPS in production and keep web and API on the same site so browsers send the session cookie. Web requests include credentials.

- Register the [Google web client](https://better-auth.com/docs/authentication/google) with redirect URI `${BETTER_AUTH_URL}/api/auth/callback/google`. Supply its client ID and secret.
- Configure the [Apple Services ID](https://better-auth.com/docs/authentication/apple) for the primary App ID and the HTTPS return URL `${BETTER_AUTH_URL}/api/auth/callback/apple`. Apple requires a registered domain for real callbacks. Put the Services ID in `APPLE_CLIENT_ID`. Use the Team ID, key ID and private signing key to generate the ES256 client secret in a secure environment. Store the result in `APPLE_CLIENT_SECRET` and rotate before expiry, at most six months. Keep the signing key out of the app and repository.
- Both platforms use the provider browser flow. Set `callbackURL` and `errorCallbackURL` to `${PUBLIC_APP_ORIGIN}/auth/callback` on web or `bmstudiosales://auth/callback` in the [Expo development or release build](https://better-auth.com/docs/integrations/expo). Keep query strings, callback URLs carrying cookies, request bodies and headers out of proxy logs and analytics.
- Better Auth checks fresh provider verification on each sign-in. Recovery requires the linked provider and the same verified email. A new verified identity gets `403 MEMBERSHIP_REQUIRED` from `GET /api/users/me` until signup, invitation acceptance or direct activation. A reserved email maps to a stable UUID through `identityIds/{emailHash}`. The reservation alone grants no access.
- After identifying the signed-in User, send `X-Expected-User` with that User’s ID on protected requests and sign-out. If another browser tab switches the cookie to a different account, a mismatch returns `401` before the action or cookie change. The header never grants access.

### Profile, sessions and Tenant settings

Run the [settings tests](src/__tests__/settings.test.ts) with the emulator suite above. The [Firebase exchange tests](src/__tests__/firebase-exchange.test.ts) cover a revoked session even after SDK token refresh. Deploy the [sessions index](../firestore.indexes.json) on `userId` and `expiresAt` ascending and verify real provider sign-in from two devices before release.

1. Sign in twice with the same linked provider. `GET /api/users/me/security` returns the current profile, provider, sign-in and expiry times and number of other active sessions. `PATCH /api/users/me` takes a fresh UUID `submissionId` and `phone` or `null` to clear the number. Username, verified identity and role stay fixed.
2. Send a new `submissionId` to `POST /api/users/me/revoke-other-sessions`. Only this session keeps access. A retry with the same ID preserves later sign-ins. The usual sign-out action ends just the current session.
3. As Admin, read `GET /api/tenant/settings`. Signup creates one `settings` map on the Tenant with `visitSessionTimeoutMinutes` set to 30. PATCH the same endpoint with a new `submissionId` and a whole number from 5 through 30 in that field. [Start a new Visit](src/__tests__/shops-visits.test.ts) to see the updated deadline. An existing Session keeps its original expiry.
4. Use [disposable emulator fixtures](src/__tests__/identity-erasure.test.ts) for closure. A fresh provider sign-in during the 30-day window gives the sole Admin access to closure recovery only. Ordinary settings remain unavailable until cancellation.

### Team demo

The [index manifest](../firestore.indexes.json) adds two collection indexes. For filtered username search, `memberships` orders `tenantId`, `role`, `status`, `pendingActivation` and `username` ascending. For recently expired links, `invitations` uses `tenantId` ascending and `expiresAt` descending. Verify both hosted queries and index readiness before release.

Use the [synthetic emulator tests](src/__tests__/invitations.test.ts) for local verification. For a hosted device check, serve the Expo web app at `PUBLIC_APP_ORIGIN`, including direct requests to `/invite` and `/auth/callback`. Set `EXPO_PUBLIC_API_URL` to `BETTER_AUTH_URL`. Both origins must be reachable on the receiving device. A localhost link requires the same host or explicit port forwarding.

1. As Admin, create a direct profile through `POST /api/users`. Check `GET /api/users?status=pending` before the first verified sign-in, then `?status=active` after it. Inspect `GET /api/users/{id}` and patch the phone number or set `status` to `inactive`. A deactivated Salesman must sign in again after reactivation.
2. Generate an invitation with `POST /api/users/generate-invite` and open the complete `inviteUrl` in a separate browser profile. Keep the token in the URL fragment and out of logs. Only the intended Google or Apple identity can accept. The link lasts seven days. Replacing it through `/api/users/invites/{id}/resend`, revoking it through `/revoke` or accepting it invalidates the old link. No email is sent.
3. Check `counts` and `remainingSeats` across pages and searches. The two seats include enabled direct profiles awaiting sign-in and live invitations. The latest ten expired invitations are separate and use no seats. A full plan returns HTTP 409 with `current.remainingSeats` set to zero. Test [permanent offboarding](retention-erasure.md) separately on an expendable fixture.

## Database boundary

- The API uses the Firebase Admin SDK. Its server credentials bypass Security Rules, so every server command must validate the actor, active membership and Tenant scope.
- [Firestore rules](../firestore.rules) deny client writes, collection queries and every read except the active Product projection below. New read projections require explicit authorization and tests.
- Keep [composite indexes](../firestore.indexes.json) aligned with queries. The [Firestore emulator](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production) does not enforce production indexes. Confirm queries and contention in a protected hosted environment before release.
- For a hosted server use an explicit `GCLOUD_PROJECT`, application default credentials and the least privilege needed by the server. Keep emulator host variables unset. Never store service account keys in the client or source control.

### Salesman access demo

Run `npm run test:emulator --workspace=server` to exercise the [access tests](src/__tests__/salesman-access.test.ts). Use disposable identities and Shops. Each request requires an active membership and a live session.

1. Have one Salesman [register a Shop](#shop-location-confirmation). Read `GET /api/shops/submissions` in that account. Only the registrant sees it there. Both that Salesman and a colleague should see only approved, non-archived Shops in `GET /api/shops`. Asking for pending or rejected Shops on that list returns HTTP 403.
2. Have Admin [reject the Shop](#shop-review). Open `GET /api/shops/submissions/{id}` as the registrant and check `rejectionReason`. Correct it with `PATCH /api/shops/{id}`, then post a fresh submission ID and the latest expected version to `/api/shops/{id}/resubmit`. Check that the reason becomes null. After approval, both Salesmen can find the Shop. It remains in the registrant's own submissions too.
3. Have the colleague start a Visit at that Shop and submit an in-person [Order](#order-submission-and-ledger). Only the visiting Salesman can link that Visit. A phone Order by either role and a manual in-person Admin Order have no Visit. Check the Shop registrant, Visit actor and Order Creator separately before and after deactivation.
4. Record a Payment, then have Admin cancel the Order. As a different active Salesman, search `GET /api/orders?status=due&search=market` for a Shop named Market Street. Open the Order and record part of the Refund. Find it under `status=partially_refunded` even after Shop archival. Settle the balance and check `status=refunded`. Verify that the Salesman has no status link, signing link, correction reason or Admin actions. Another Tenant cannot find or refund the Order.

The private Shop document holds the current `rejectionReason` alongside the Shop state so a bounded list needs no audit queries. The [submission contract](../packages/shared/src/schemas/shop.schemas.ts) excludes the review history. The general Shop response omits the reason. Only Admin review includes previous decisions.

### Shop map

Send an authenticated `POST /api/shops/map` with a JSON body such as `{"north":20,"south":19,"west":72,"east":73}`. This is a read. Keep coordinates out of URLs and logs. Bounds include their edges. A west value larger than east crosses the date line. The [request](../packages/shared/src/schemas/shop.schemas.ts) accepts the directory's optional `search` name prefix, `approvalStatus` and `includeArchived` (`"true"` or `"false"`). Salesmen see only Available Shops, including when they registered a pending or archived Shop. Only Admins may include archived Shops.

The [map tests](src/__tests__/shop-map.test.ts) in `npm run test:emulator --workspace=server` find a Shop beyond the first directory page. Each pin includes the Shop ID, name, address line, approval status, archive time and current reference coordinates. The API returns up to 50 pins. When `hasMore` is true, zoom in or narrow the search. This is a viewport query without distance ranking or pagination.

Before hosted use, verify the four [Shop indexes](../firestore.indexes.json) ending in `referenceLocation.latitude`, `referenceLocation.longitude`, `nameKey`. Exercise each approval and archive filter combination with and without search. The query reads at most 51 matching Shop documents, but [index entries scanned](https://firebase.google.com/docs/firestore/query-data/multiple-range-fields) depend on the viewport and data distribution. Verify scans on representative areas in the protected hosted environment.

### Shop review

1. Open `GET /api/shops?approvalStatus=pending_approval&limit=10` as Admin. Use `pagination.totalCount` for the pending count. The default list excludes archived Shops.
2. From that queue or a `shop_review` notice, read `GET /api/shops/{id}/review`. The [response](../packages/shared/src/schemas/shop.schemas.ts) includes the current Shop and location evidence, registrant, last rejection reason and a [bounded page](#bounded-list-reads) of history from one snapshot. History sorts by descending Shop version. A cursor applies only to that Shop.
3. To reject, post `{"submissionId":"28e08d77-9030-4414-9b35-eae3321d1ea3","expectedVersion":1,"reason":"Please correct the phone number."}` to `/api/shops/{id}/reject`. Use the reviewed version and a fresh UUID for each decision. For `/approve`, omit the reason. Approval leaves location trust unchanged. Retry an uncertain request unchanged. On a stale version, refresh the review before deciding again.

The [emulator suite](src/__tests__/shop-review.test.ts) follows that same Shop through correction, resubmission and approval. Before hosted use, verify the two [auditLogs indexes](../firestore.indexes.json) for Shop history and the latest rejection.

### Shop location confirmation

1. In the local emulator, use the [Shop registration example](../docs/audit/2026-08-31/minimal-v1-data-contracts.md#payload-examples) to post a Shop to `/api/shops`. Start with a fresh UUID. Supply the primary phone with a leading `+` and country code. Omitting the address or sending blank text or `null` creates a Shop without an address.
2. As Admin, read `GET /api/shops/{id}` and review the source, accuracy, fix time, precision and mock signal when available. Post `submissionId`, `expectedVersion` and `expectedReferenceLocationRevisionId` to `/api/shops/{id}/reference-location/confirm`. Take both version and revision ID from that reviewed Shop. A stale version or revision returns HTTP 409. Retry an uncertain submission unchanged.
3. Check the returned Shop. Approval stays unchanged. Only a precise High or Highest current fix with explicit `not_mocked` and positive reported accuracy no worse than 30 metres becomes trusted. Manual, geocoded and lower-quality proposals stay untrusted after confirmation. The Visit reading age limit applies to Visit evidence only.
4. Patch the Shop with a new `submissionId`, the current `expectedVersion`, `addressLine: null` and a complete manual proposal. The cleared address and new pending, untrusted revision appear in the response. Omitting `referenceLocation` keeps the existing revision and decision. Archive with `POST /api/shops/{id}/archive` and find it with `GET /api/shops?includeArchived=true`. Only `/restore` may change an archived Shop. Both actions require the current version and a fresh submission ID.

The [lifecycle tests](src/__tests__/shop-lifecycle.test.ts) exercise authorization, retries, the trust boundary and Visit history. A confirmation compares the current Shop with its immutable proposal in `shopReferenceLocationRevisions`. It updates the Shop projection and appends a private `location_confirmed` event to `auditLogs` with the revision ID, trust decision, policy version, actor and time. Prior proposals and Visits stay intact. Verify actual permission, mock and accuracy reporting on a physical device and the [Shop sort indexes](../firestore.indexes.json) in a protected hosted environment before release.

### Shop notification delivery

Each Shop change commits an audit event. Registration by a Salesman and resubmission also queue an Admin notice. Approval and rejection queue a notice for the registering Salesman. The private `tenants/{tenantId}/shopNoticeOutbox` entry and inbox row use the audit event UUID. Delivery checks the active Tenant and recipient in the same transaction that consumes the entry and creates the row. An ineligible recipient gets no row. The audit history remains intact.

The API attempts delivery immediately after commit. A delivery failure leaves the Shop acknowledged and the notice queued. Each running server retries the oldest 25 entries once per minute. Deploy the [collection group index](../firestore.indexes.json) on `shopNoticeOutbox.createdAt` and keep at least one process running. The [emulator tests](src/__tests__/shop-events.test.ts) cover interrupted delivery and concurrent retries.

### Notification inbox

The [inbox API](src/routes/notifications.routes.ts) scopes each request to the current Tenant and recipient. Only the server can access these private Firestore documents. The Shop dispatcher and the Order and Visit commands check active membership and role in the delivery transaction. Push delivery is deferred.

1. Read `GET /api/notifications/unread-count` for the bell. Open `GET /api/notifications` for a [bounded page](#bounded-list-reads). The page, its filtered total, the recipient's full `unreadCount` and the opaque `readThrough` token share one snapshot. The [shared schema](../packages/shared/src/schemas/notification.schemas.ts) binds each destination to the event type. Use `relatedEntityId` to resolve the resource in an available, authorized screen. An Admin's pending Shop targets `shop_review`. The Salesman receives `shop_detail` after a decision.
2. Send `PATCH /api/notifications/{id}/read` to mark one row. A repeat or unknown ID succeeds without changing another recipient's state. Read time is set only once.
3. For all unread rows, send `PATCH /api/notifications/mark-all-read` with just the first page's `readThrough` in the JSON body. Repeat with the same token while `hasMore` is true. Each transaction updates up to 200 rows delivered by the snapshot time. New arrivals stay unread even if a delayed Shop event has an older creation time. On failure, refresh before retrying because earlier batches can already have committed. Refresh the page and badge on completion.

Each API process checks for expired read notices hourly and drains a backlog at up to 100 rows per minute. Acknowledged rows become eligible 90 days after first read. Unread rows remain in the inbox. Compaction leaves the source audit history intact. Tenant erasure removes all remaining inbox rows and queued deliveries. Before hosted use, deploy the [indexes](../firestore.indexes.json) on `userId`, `isRead`, `deliveredAt` within each inbox and `readAt` across the notifications collection group. Verify the queries and worker in the hosted environment.

Run `npm run test:emulator --workspace=server` to exercise the [two-session demo](src/__tests__/inbox.test.ts) and [Tenant erasure](src/__tests__/tenant-erasure.test.ts) with isolated fixtures.

### Bounded list reads

Authenticated lists accept `limit` (1–100, default 10). Request the first page without a cursor. Direct `page` jumps (1–100, default 1) cap skipped reads. For sequential navigation, pass the returned `pagination.nextCursor` as `cursor`, omit `page` and keep the same filters and limit. This also reaches page 101 and beyond. A null cursor ends the list. Changing the User, Tenant, list or filters requires a fresh first page. Invalid cursors return HTTP 400.

Each response includes `currentPage`, `limit`, `totalCount`, `totalPages` and `nextCursor` under `pagination`. Each page and its count share a read snapshot. Later pages reflect subsequent writes. The document ID breaks ties in the direction of the last sort field. The [emulator examples](src/__tests__/bounded-lists.test.ts) cover changes between pages.

Combine filters within a row. `search` matches a case-insensitive prefix. Date bounds are UTC ISO timestamps, with `from` inclusive and `until` exclusive. The server enforces role and Tenant visibility before pagination.

| GET path                 | Filters                                                                                                                                          | Sort                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `/api/shops`             | `search` by name, `approvalStatus` (Salesmen only see approved Shops), Admin `includeArchived`                                                   | `sort=name_asc` (default) or `sort=name_desc`                            |
| `/api/shops/submissions` | Salesman's own non-archived registrations, `search` by name and `approvalStatus`                                                                 | `sort=name_asc` (default) or `sort=name_desc`                            |
| `/api/products`          | `search` by name, `includeArchived`                                                                                                              | `sort=name_asc` (default) or `sort=name_desc`                            |
| `/api/orders`            | `shopId`, `search` by snapshot Shop name, one `status` (fulfilment, Hold, Payment, Refund, `cancelled` or `pending_collection`), `from`, `until` | Newest first. Search sorts by Shop name, then newest first               |
| `/api/visits`            | `shopId`, case-insensitive full `shopName` or prefix `search`, `salesmanId`, `reviewStatus`, Admin `queue=review`, `from`, `until`               | Latest start first. Search sorts by Shop name, then latest start         |
| `/api/visits/sessions`   | Salesman's own unfinished Sessions, optional `shopId` for [occupancy](#salesman-visit-recovery)                                                  | Latest start first                                                       |
| `/api/users`             | `search` by username, `status` (`active`, `pending`, `inactive`)                                                                                 | Salesmen by username ascending. Admin and both invite lists are separate |
| `/api/notifications`     | `isRead`, `from`, `until`                                                                                                                        | Recipient's newest first                                                 |

The Shop list now excludes archived entries by default, as the Product list does. Admins can pass `includeArchived=true` on either list. Pending Collection matches Unpaid and Partially Paid Orders with a positive outstanding balance. Cancelled Orders keep their historical Payment Status and leave Pending Collection.

Deploy the [composite indexes](../firestore.indexes.json) before hosted checks. The private Shop and Product documents use `nameKey`. Orders store `shopNameKey` and derived `statusKeys`, refreshed with balance or lifecycle changes.

### Dashboard metrics

Authenticated `GET /api/dashboard/metrics` accepts [no query parameters](../packages/shared/src/schemas/dashboard.schemas.ts). The [route](src/routes/dashboard.routes.ts) verifies access and reads one Order total and three counts in one Firestore snapshot. There is no comparison period or trend. An empty business has `"0.00"` Order value and zero counts.

| Field              | Admin scope within the current Tenant                                                                                                                                                         | Salesman scope                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `totalRevenue`     | All-time INR value of submitted Orders, including Admin phone Orders, held and delivered Orders. Cancellation removes the full Order value. Payments, Corrections and Refunds have no effect. | Only Orders the signed-in User created, regardless of intake method or Shop registration. |
| `totalVisits`      | All-time count with `reviewStatus` of `auto_verified` or `admin_accepted`, with or without an Order. Late completions count only after Admin acceptance.                                      | Only Visits matching the caller’s `salesmanId`.                                           |
| `activeSalesmen`   | Current active Salesman memberships with `pendingActivation=false`, as in Team. Invites, unactivated profiles and inactive accounts are excluded.                                             | Only the caller’s own active membership.                                                  |
| `pendingApprovals` | Current Shops with `approvalStatus=pending_approval` and `archivedAt=null`, as in the approval queue.                                                                                         | Only Shops the caller registered.                                                         |

[Submission and cancellation](src/services/order.service.ts) update exact decimal totals under `tenants/{tenantId}/revenue` in the same transaction as the Order. The Admin reads the `tenant` document and a Salesman reads their Creator ID document. Deactivation changes the current team count while preserving historical Orders and accepted Visits.

The Admin Dashboard separately requests `GET /api/orders?page=1&limit=3` and `GET /api/visits?page=1&limit=3`. They show the latest submissions and starts across all statuses, including cancelled Orders and unaccepted attempts. Each list has its own snapshot.

Run `npm run test:emulator --workspace=server` for the [Dashboard demo](src/__tests__/dashboard.test.ts). A Salesman registers a Shop. A colleague submits ₹1,250.50 and the Admin submits ₹500 by phone and collects ₹10. A cancelled third Order contributes nothing. Check ₹1,750.50 for the Admin, ₹1,250.50 for the colleague and ₹0.00 for the registrant. Another example checks automatic acceptance, rejection and approval after a force-close.

### Product catalog

1. In the local emulator, sign in as Admin. Post a fresh UUID `submissionId`, `name: "Citrus Soap"` and `sellingPrice: "25.5"` to `/api/products`. Check the response for the canonical INR price `"25.50"`. Use the Product in an Order, then patch `/api/products/{id}` with a new submission ID, `expectedVersion: 1` and `sellingPrice: "27.20"`.
2. Post a new `submissionId` and the current `expectedVersion` to `/api/products/{id}/archive`. Retry the same request unchanged if the response is lost. A stale version returns HTTP 409 with the current Product. Archive removes the Product from new Order selection and releases its name. Check that the earlier Order still shows the original price.
3. Read `GET /api/products?search=citrus&includeArchived=true&sort=name_desc` and open the archived Product with `GET /api/products/{id}` as Admin. Create a second Product named `CITRUS SOAP`. Post the archived version and a fresh submission ID to `/api/products/{id}/restore` and expect HTTP 409. Rename the second Product, then restore the original using its current version and a new submission ID. Check that a new Order uses the edited price.

The [Product service](src/services/product.service.ts) commits each archive or restore with its private `auditLogs` event, command receipt, active name reservation change and Firebase projection change in one transaction. The [catalog](src/__tests__/products.test.ts), [Order](src/__tests__/orders-payments.test.ts) and [Security Rules](src/__tests__/firestore-rules.test.ts) tests cover these steps. Verify the [Product sort indexes](../firestore.indexes.json) and repeat the read checks on a device against protected hosted services before release.

### Review and recover an Order

Use an authenticated Admin in the local emulators with an approved Shop and an active Product priced at ₹125.50. The [Order API tests](src/__tests__/orders-payments.test.ts) run these checks with synthetic records.

1. Send `POST /api/orders/preview` with `shopId`, `intakeMethod: "phone"` and `items: [{ productId, quantity: 2 }]`. This read-only transaction checks the Shop and up to 100 distinct Products. Verify the Shop name, Product snapshot, `expectedProductVersion` and `totalAmount: "251.00"`. It creates no Order, submission receipt, notification or link.
2. For `POST /api/orders`, use a fresh `submissionId` and send only the selected Shop, intake method and each reviewed `productId`, `quantity` and `expectedProductVersion`. To test a conflict, change the Product price before submitting. Expect HTTP 409 and repeat the preview before deciding whether to submit at the new price. An unavailable Product returns HTTP 400 with the requested `current.productId` so the User can remove the line.
3. Simulate losing a successful response. Read `GET /api/orders/submissions/{submissionId}` in the same account. The response contains only `submissionId` and `orderId`. Open that Order if present. An unknown ID, another actor’s receipt or a different command returns `orderId: null`. A prior request could still be in flight. Reuse the submission ID on explicit retry and never replay on reconnect.

### Salesman Order recovery

Run `npm run test:emulator --workspace=server` for the [connected field Orders](src/__tests__/field-orders.test.ts). Use a synthetic Admin and two Salesmen in one Tenant.

1. As the first Salesman, search `GET /api/products?search=mint` and [review a phone Order](#review-and-recover-an-order) for two packs at ₹25.50 each. Confirm ₹51.00 and submit once. The server records the signed-in Creator. No stock field, Visit or approval is required.
2. Record ₹18.25 by UPI and use `mark-paid` for the remaining ₹32.75. As Admin, cancel the Order. As the second Salesman, [find the Refund](#salesman-access-demo) and record the ₹51.00 actually returned. That Salesman can read the balance but cannot open the summary or request a signing link.
3. Start a [Visit](#salesman-visit-recovery) as the first Salesman. Preview two packs with `intakeMethod: "in_person"`. Keep the Visit ID out of the price preview. Include it as `visitId` on the final submission. Have Admin change the price before submission. HTTP 409 leaves the Session open and creates no Order. Review the new price and submit explicitly.
4. To test a late finish, have Admin force-close the Session between that second review and submission. The Order and Visit completion commit together. The Session stays closed. The Order has a Visit Review Hold and its 24-hour cancellation window starts immediately. Have Admin accept the Visit and start preparation.
5. To recover a lost response, look up the submission ID and read `GET /api/orders/{id}` for current [Salesman detail](../packages/shared/src/schemas/order.schemas.ts). An identical retry returns the original acknowledgement. Only the fresh detail reflects later collections, Refunds, Hold changes and fulfilment. The Creator can share a valid status link and use the separate [optional signing action](#optional-order-signing).

### Salesman Visit and Order history

Run `npm run test:emulator --workspace=server` with the synthetic accounts in the [Visit](src/__tests__/field-visits.test.ts), [Order](src/__tests__/field-orders.test.ts) and [access](src/__tests__/salesman-access.test.ts) suites.

1. As a Salesman, page through `GET /api/visits?limit=1` using `pagination.nextCursor` with the same filters. This includes all your attempts. The [unfinished Sessions list](#salesman-visit-recovery) excludes completed work. A non-null `lateCompletedAt` confirms submission after timeout or force-close.
2. As Admin, reject a completed Visit with an Order. Compare `GET /api/visits/sessions/{visitId}` with `GET /api/orders/{orderId}` as the Creator. The Visit keeps its rejection and resolution time through the Order Review Hold, release or cancellation. Archive the Shop and verify both details retain the original Shop name with `shopAvailable` false.
3. On a phone Order, [correct a fulfilment mistake](#order-lifecycle) and a [Payment](#order-submission-and-ledger). Check the Creator sees the corrected stage, the superseded version and effective collections. Internal reasons, ledger notes and Payment Correction records stay private. `GET /api/orders?status=pending_collection` excludes cancelled and fully paid Orders.
4. After paid cancellation, [find the Refund](#salesman-access-demo) as a colleague. Check the financial history and remaining balance. The response omits the Creator’s Visit ID, review and operational timeline. The colleague cannot open the Visit or share the Order.

### Order submission and ledger

Run the [API examples](src/__tests__/orders-payments.test.ts) and [concurrency checks](src/__tests__/order-concurrency.test.ts) on the local emulators. Use a new UUID `submissionId` for each command, keeping it unchanged only when retrying the same operation.

1. Post `shopId`, `intakeMethod` and `items` to `/api/orders`. Use an approved, unarchived Shop. Each of up to 100 distinct lines contains `productId`, positive integer `quantity` and `expectedProductVersion` from the reviewed catalog. A changed Product returns HTTP 409 so the User can review the latest price. The server snapshots business and Shop names, Creator, intake, Product names and prices, quantities and exact INR totals. The receipt includes the authorized `shareUrl`.
2. Choose `phone` without a Visit, or `in_person`. An in-person Salesman Order requires the caller’s matching `visitId`. Only the visiting Salesman can link the Order. A completed Session releases the Shop. A late Order linked to an expired or force-closed Session keeps that Session closed and requires review.
3. For a collection, post a decimal string `amountPaid` and `paymentMethod` to `/api/orders/{id}/payments`. To record the full outstanding balance, post the method to `/api/orders/{id}/mark-paid` without an amount. Payment and Refund commands accept `cash`, `upi` or `bank_transfer`, with optional `reference` and `notes`. The recorder’s receipt includes those fields. Only Admin sees them in history.
4. Before the first Refund, Admin can post `expectedVersion`, `effectiveAmount` (two decimal places, including `"0.00"`) and a `reason` to `/api/orders/{id}/payments/{paymentId}/corrections`. The original Payment stays in history. The correction recalculates the balance without moving money.
5. Cancel the Order using the [lifecycle commands](#order-lifecycle). Any active same-Tenant Admin or Salesman who returned money can post `expectedVersion`, `amount` and `refundMethod` to `/api/orders/{id}/refunds`. Use the latest Order version and an amount up to `refundDue`. Refresh after HTTP 409. Confirm that another Payment, a Correction after the first Refund and any attempt to edit a Refund fail.

### Order lifecycle

Use synthetic data in the local Firestore and Auth emulators. The [Order lifecycle tests](src/__tests__/order-lifecycle.test.ts) demonstrate the commands below. Each Admin Order action posts to `/api/orders/{id}/{action}` with a fresh UUID `submissionId` and the reviewed Order’s `expectedVersion`. Retry a lost response with the same body and path. A stale version returns HTTP 409. Refresh detail and review the change before making a new decision.

1. Submit a phone Order. Read `GET /api/orders/{id}` as Admin. Check `allowedActions`, `activeHolds`, `fulfilmentStage` and the newest-first `history`. Each history entry records the resulting stage and Holds at that version. Payments, Corrections and Refunds have separate histories. The Salesman projection excludes internal reasons, correction records and Admin actions. Salesmen see their own Orders unless they use the [Due, Partially Refunded or Refunded filters](#salesman-access-demo). Those filters include other Creators' Cancelled Orders with positive effective collections in the same Tenant.
2. Advance the Order with `start-preparing`, `ready-for-dispatch`, `dispatch` and `deliver` in sequence. Dispatch means physical departure. Any active Hold blocks advancement and correction. For a factual mistake, send `correct-fulfilment` with the current `expectedStage`, actual `targetStage`, `confirmed: true` and a `reason`. Check the new entry’s `supersedesVersion` and the original event. The command leaves money and prior notifications intact.
3. For a second Order, take the token from the fragment of the authorized `shareUrl`. Keep this credential and all paths containing it out of logging and analytics. Read `GET /api/orders/public/{token}` without a session. A link expires after 30 days and a revoked link fails immediately. Inspect `cancellationAction`. In the first 24 hours, before preparing, `cancel` allows `POST /api/orders/public/cancel`. After preparation begins and before dispatch, `request` allows `POST /api/orders/public/request-cancellation`. Both commands take only `token` and `submissionId`. With no available action the field is null. Corrections never restart the clock or restore direct cancellation after preparation or any Retailer cancellation after recorded dispatch.
4. Submit a request and check `GET /api/orders?status=cancellation` and the Admin inbox. A timely request stays pending past the deadline. Use `approve-cancellation` or `reject-cancellation` with a reason. Approval cancels the whole Order. Rejection releases only the Cancellation Hold and preserves the original stage. A fresh request is possible within the remaining window, while a retry of an old request cannot create another Hold.
5. Complete an in-person Salesman Order with a Visit that needs review. Find it with `status=visit_review`. As Admin, post `submissionId`, `decision` (`accept` or `reject`) and `reason` to `/api/visits/{visitId}/review`. Acceptance releases only the Visit Review Hold. Rejection sends the open Order to `status=order_review` in the same transaction. Use `release-for-fulfilment` with a reason or cancel the Order. The rejected Visit keeps its decision and evidence deadline.
6. Use `cancel` with a reason on a pre-dispatch Order even after 24 hours. If a Retailer request is pending, a separate Admin cancellation marks it `superseded`. A factual correction of a mistaken dispatch can establish that goods have yet to leave and allow this Admin decision. The earlier dispatch record still blocks Retailer cancellation and automatic cancellation on Shop rejection. A real dispatch cannot be undone as a return. Check `cancelledAt`, the preserved items and payment history, and the amount due back. Cancellation never initiates a Refund.

Admin detail resolves the Creator’s display name at read time. Permanent offboarding replaces it with “Former Salesman” while preserving the actor ID and ledger. For a linked Visit, check the review status, start time, evidence failure reasons and whether a live photo was captured. The corresponding `visit_rejected` event gives the decision time, reviewer and reason. The Order response never includes photo locations or GPS readings.

Before hosted use, verify the existing [indexes](../firestore.indexes.json) on `orders.statusKeys` and the audit history query by entity type, ID, event type and descending version. ADM-08 owns the Admin sharing controls. RET-01 and RET-02 own the Retailer client and page.

### Authenticated Order Summary

Use `GET /api/orders/{id}/summary` as the active Tenant Admin or Salesman Creator. The [summary endpoint](src/routes/orders.routes.ts) returns the same public-safe fields as the Retailer API and sets `Cache-Control: no-store`. An expired or revoked status link disables link-based cancellation but does not prevent an authorized print. The summary never contains a bearer link, employee details, private ledger entries or signing data. Check [authorization and parity](src/__tests__/orders-payments.test.ts) with synthetic Orders. The public Retailer page remains a separate milestone.

### Optional Order signing

Order submission never contacts Documenso. Only the active Tenant Admin or the Salesman who submitted the Order can use the [signing routes](src/routes/order-signing.routes.ts). Use the [synthetic API tests](src/__tests__/order-signing.test.ts) for the local demonstration. The demo project ignores hosted signing credentials. Local tests intercept the Documenso exchange. They send no real signing requests or email and cannot verify hosted delivery or retention.

When Documenso is unconfigured, the authorized `GET /api/orders/{id}/signing` returns `disabled` so Order detail can explain availability without collecting an email address. A provider draft can be retried with the original email. A cancelled envelope is terminal and offers no retry or signing link.

1. After the server acknowledges the Order, explicitly post a fresh UUID `submissionId` and the shop owner's `recipientEmail` to `/api/orders/{id}/signing`. The server sends one [Order Summary PDF](src/services/order-signing-pdf.ts) to Documenso. It uses the submitted names, reference, time, quantities and INR prices and totals. The embedded font covers Latin and Devanagari. If it cannot print a name, the signing request stops with HTTP 422.
2. Manually share the returned `signingUrl` with the intended recipient. Treat this link as a bearer credential. Never store the link in a list, cache, analytics or logs. To share it again, request `GET /api/orders/{id}/signing/link`. Only pending, unsigned requests return a link. Read `GET /api/orders/{id}/signing` for status alone. The server checks [Documenso's v2 API](https://app.documenso.com/api/v2/openapi.json) directly. No client callback can mark an Order signed.
3. Retry an interrupted POST with the same body. The private `tenants/{tenantId}/orderSignatures/{orderId}` record holds a recipient digest and provider references. A different recipient conflicts. If the response from creation was lost, the server searches for the exact opaque reference. An unresolved match returns HTTP 503 and requires operator reconciliation before creating anything else. Signing never changes the Order, its cancellation clock, fulfilment, Visits, Holds, Payments or Refunds.

**REL-01 before live data.** [Documenso API tokens grant full team access](https://docs.documenso.com/docs/developers/getting-started/authentication#token-scope). Use an isolated team for this integration in each environment. Restrict team membership, keep the token in the server secret `DOCUMENSO_API_KEY` and rotate it regularly. Missing credentials disable signing requests only.

With synthetic data, verify field placement, manual link access, decline, expiry, completion, recovery after a lost response and the absence of any automatic mail, including reminders and completion notices. Check access to an already shared link during closure. Verify provider retention, access restrictions and [permanent erasure](retention-erasure.md#final-closure) before enabling customer use. The emulator tests cannot establish hosted behavior.

### Firebase Product read contract

An active Admin or Salesman can get a single `tenants/{tenantId}/activeProducts/{id}` document by ID. It contains exactly the shared `productSchema` response. The search key `nameKey` stays private. Archive deletes this projection and restore republishes it at the new version. Both roles lose direct Firebase access during archival. Only the Admin can read archived detail via the API. No composite index is needed for the single document read.

A signed-in member posts an empty object to `/auth/firebase-token`. The server checks the [Better Auth session](src/auth.ts) and active membership, then issues a [Firebase custom token](https://firebase.google.com/docs/auth/admin/create-custom-tokens) for the Better Auth User UUID. Grant the hosted runtime signing permission only on the intended service account. The token carries `sid`, `tenantId`, `role` and `tokenVersion`. Each allowed read checks three private documents.

- `sessions/{sid}` must belong to the UID and contain a nonempty token and an unexpired Firestore timestamp. The [Firestore adapter](https://github.com/yultyyev/better-auth-firestore) owns these documents. Sign-out waits for session deletion.
- `memberships/{uid}` must be active, have completed activation and match the UID, Tenant, role and version. Deactivation revokes the member’s sessions transactionally.
- `tenants/{tenantId}` must be active with the designated Admin matching the Admin role. Closing and closed Tenants cannot receive grants or perform normal actions. During the 30-day grace period the designated Admin can sign in again, check the pending closure and cancel it. The recovery command rechecks the verified provider session, membership, exact closure and deadline transactionally.

The focused tests above exercise Google and Apple callbacks, cancellation, provider recovery, SDK Product reads and access denial after session or membership changes, including after Firebase refresh. REL-01 still requires hosted provider, device, rules and signing checks.
