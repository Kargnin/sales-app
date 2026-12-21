# Admin-first implementation backlog

Updated 21 December 2026 from the 31 August audit.

The [final v1 implementation plan](./final-implementation-plan.md) sets execution order and milestone gates. This backlog supplies detailed acceptance criteria. FND-01 through FND-08 have passed. ADM-00 through ADM-14 passed CI. The [Admin gate](./admin-acceptance.md) cleared the way for the Salesman milestone. SAL-01 through SAL-08 and the [loading and error checks](./loading-and-error-states.md) passed CI. Checked items describe evidence for that task only.

## Working rules

- Treat lifecycle and authorization work as server-owned. Client permission checks improve routing and presentation but never replace server checks.
- Implement each task as a demonstrable vertical slice with tests, empty/loading/error/connectivity states where relevant, and updated documentation.
- Do not call a screen complete while its primary CTA is inert, uses mock data, stores a local-only URI, or navigates to a missing route.
- Make request/response contracts executable shared schemas rather than parallel TypeScript assumptions.
- Record domain decisions before encoding them in routes or screens.
- Resolve non-major v1 details through the smallest safe workflow; place richer state, permissions, integrations, or exception handling in `docs/future-enhancements.md` unless it changes the core product or release boundary.
- Escalate only decisions that change v1 scope, actor/Tenant authority, core lifecycle or money/retention semantics, an irreversible operation, or a material external commitment. Routine edge cases are implementation work, not product questions.
- Preserve database regression coverage in the Firestore emulator and add focused tests for real P0/P1 failures.

## Definition of done for every task

- [ ] Acceptance criteria below are met on the supported platforms and roles.
- [ ] Server authorization and tenant/resource scoping are tested where data is read or mutated.
- [ ] Client states include loading, empty, success, validation, recoverable error, and forbidden states as applicable.
- [ ] Typecheck, affected unit/integration tests, and an appropriate end-to-end or manual acceptance path pass.
- [ ] No drift between deployed read policy, indexes and contracts, duplicated wire type, hardcoded environment URL or persisted local device URI is introduced.
- [ ] Separate review and test agents verify the work independently. Record results and a reproducible demonstration path before moving to the next task.
- [ ] `CONTEXT.md`, ADRs, API/feature documentation, and this backlog are updated when behavior or decisions change.
- [ ] Accessibility labels, touch targets, contrast, keyboard behavior, and responsive layouts are checked for changed UI.

---

# Milestone A — shared foundations required for Admin completion

These are Admin-enabling tasks, not a detour into the Salesman build.

## FND-01 — Resolve domain decisions and documentation conflicts

**Priority:** P0

**Dependencies:** None

**Status:** Complete through `DEC-044`, including contributor-instruction correction and tracked stale-document cleanup.

- [x] Make each User belong to exactly one Tenant and require email identity to be globally unique.
- [x] Define rejected Shop correction: rejection requires a reason, retains the same Shop, and only explicit resubmission changes rejected to pending approval.
- [x] Keep Shop archival separate from approval, prohibit normal hard deletion, retain all history, block new Visits/Orders, and let Admin restore the prior approval state without cancelling existing Orders.
- [x] Treat successful Order submission as Retailer acceptance by default; do not add a Retailer confirmation state or action, and make the secure public link a summary/tracking/cancellation surface.
- [x] Let the Admin or Salesman Creator optionally request a Documenso signature after submission. Acceptance and all other Order policies remain independent (`DEC-041`).
- [x] Use a 24-hour maximum Retailer Cancellation Window: direct cancellation before fulfilment starts, an Admin-reviewed Cancellation Request after start but before dispatch, and no normal Retailer cancellation at/after dispatch or expiry.
- [x] Atomically apply a Cancellation Hold when an eligible request is submitted; keep it valid beyond the 24-hour deadline, block all further fulfilment until Admin decides, then cancel on approval or resume the preserved state on rejection.
- [x] Make Order review exception-only: direct phone and accepted-Visit Orders need no Admin approval; a `review_required` linked Visit creates a Visit Review Hold, the cancellation clock still starts, and Visit acceptance releases only that hold.
- [x] On Visit rejection, atomically replace the Visit Review Hold with an Order Review Hold; never auto-cancel, and require Admin to release or cancel the independent Order with an audited reason without clearing other holds.
- [x] Use the Admin-controlled fulfilment graph `not_started → preparing → ready_for_dispatch → dispatched → delivered`; treat Preparing as fulfilment start, Dispatched as physical pickup/departure, Holds as separate pauses, and Cancelled as a separate Order outcome.
- [x] Keep normal fulfilment forward-only; correct factual recording mistakes through a separate reason-required Admin command that preserves superseded history and never reopens cancellation or silently compensates payment/notification effects.
- [x] Derive an immutable factual Creator for every manual Order, keep intake method and Visit separate, give Admin phone Orders no Salesman attribution/credit, and defer any explicit performance-credit or connector actor model.
- [x] Keep inventory and production management outside the initial release: Order quantity records demand without availability checks, reservations, decrements, restoration, or stock-based rejection; track reconsideration only in [`FUT-03`](../../future-enhancements.md#fut-03--inventory-management-discovery).
- [x] Adopt the [minimal v1 Product and Shop data contracts](./minimal-v1-data-contracts.md): Product name plus INR selling price; Shop name, normalized primary phone, optional one-line address, and mandatory reference-location proposal; immutable Product snapshots and Shop location Revisions; evidence-led enrichment only through [`FUT-06`](../../future-enhancements.md#fut-06--richer-product-and-shop-master-data).
- [x] Let Admins and Salesmen record actual Payments without Admin reconciliation; default entry to the outstanding balance, allow a smaller partial amount, derive Unpaid/Partially Paid/Paid immediately, and make Pending Collection an Order-list filter for Unpaid or Partially Paid Orders with a positive collectible balance.
- [x] Keep submitted Orders immutable in v1: entry is editable only before server-acknowledged submission; afterward Shop/provenance/items/prices/quantities/totals never change, partial cancellation does not exist, and correction requires whole-Order cancellation plus a new submission. Track amendment discovery only in [`FUT-07`](../../future-enhancements.md#fut-07--submitted-order-amendment-discovery).
- [x] Let Admin directly cancel any whole Order before Dispatched regardless of the Retailer window, require reason/actor/time, deny Salesman post-submission cancellation, and keep paid Orders cancellable while tracking repayment separately.
- [x] Keep cancellation immediate and preserve Payment history; record actual repayment through one or more partial Refunds, cap each new Refund at the transactionally current refundable balance, derive a separate Not Required/Due/Partially Refunded/Refunded status, and keep non-money-moving Payment Corrections distinct.
- [x] Let any active same-Tenant Admin or Salesman record an actual Refund immediately on any Cancelled Order without assignment, approval, reconciliation, Visit, or evidence; show Admin/Salesman the role-appropriate internal history and keep Payment Correction Admin-only.
- [x] Let Admin correct a Payment's effective amount with a required reason only before the first Refund; preserve every version, let the first Refund permanently close Payment Correction, never permit Refund mutation in v1, and defer richer financial exceptions to [`FUT-08`](../../future-enhancements.md#fut-08--post-refund-financial-correction-discovery).
- [x] Show Retailers only Refund Status, refunded amount, remaining amount due back, and update time on the existing secure link; add no Refund action, acknowledgement, internal history, or separate outbound notification.
- [x] Give each Tenant exactly one active, protected Admin created at signup; treat Owner as persona copy rather than a role, derive every later member as Salesman, use secure recovery rather than Admin replacement, and defer multi-Admin/ownership transfer to [`FUT-09`](../../future-enhancements.md#fut-09--multi-admin-and-tenant-ownership-transfer-discovery).
- [x] Produce only a printable/shareable non-statutory Order Summary in v1, label it “Not a tax invoice,” remove all tax inputs/modeling, issue statutory documents outside the app, and defer the complete tax/invoicing model to [`FUT-10`](../../future-enhancements.md#fut-10--statutory-invoicing-and-tax-model-discovery).
- [x] Create the secure Order Status Link only after acknowledged Order submission and share it manually in v1: an Admin may share any same-Tenant Order, while a Salesman may share only an Order for which they are the immutable Creator. Sharing is repeatable, does not prove delivery or affect Order validity or the 24-hour cancellation clock, and automatic delivery remains deferred to [`FUT-11`](../../future-enhancements.md#fut-11--automatic-retailer-link-delivery-discovery).
- [x] Exclude embedded interactive Admin web maps from v1 and its end-to-end acceptance while retaining native maps and the broader responsive Admin web workflows. Web Shops use list/search/detail, address and coordinate/trust/evidence presentation, an external Open in Maps action, and a non-map reference-location proposal path; remove every misleading web Map toggle, picker, and placeholder, and reconsider embedded maps only through [`FUT-12`](../../future-enhancements.md#fut-12--interactive-admin-web-map-discovery).
- [x] Use Cloud Firestore as the only database. Use Firebase SDK reads within Security Rules and transactional Admin SDK business writes (`DEC-038`, [ADR 0006](../../adr/0006-firestore-and-provider-auth.md)).
- [x] Use Better Auth with Google and Apple and a Firestore adapter. Authorize Firebase reads only for live sessions and active membership (`DEC-039`).
- [x] Use opt-in Umami reporting through the server relay under DEC-044.
- [x] Adopt `DEC-036` and [`ADR 0004`](../../adr/0004-governed-retention-and-erasure.md): retain active-Tenant Order/Payment/Refund/minimal audit history; make raw Visit photo/precise GPS evidence purge-eligible one year after final resolution unless held; immediately revoke and then pseudonymize permanently offboarded Users; and erase eligible Tenant data after a 30-day closure grace while sealing only explicitly legally required records.
- [x] Begin with fresh Firestore documents. Leave all prototype datasets isolated and untouched.
- [x] Retain failed verification as a review-required Visit Attempt; let Admin accept/reject it, distinguish manual acceptance from automatic GPS verification, retain failures/evidence, and keep associated Orders independent.
- [x] Require live-camera photo for automatic verification, prohibit gallery/file evidence, and send missing/failed camera capture to Admin review without blocking the Visit Attempt.
- [x] Model a Visit as an explicit Start/Complete Session and permit at most one active Session per Shop, completed with an Order or “Finish without Order.”
- [x] Make Visit Session timeout an Admin-managed Tenant Setting enforced by the server with a hard maximum of 30 minutes.
- [x] Default Visit Session timeout to 30 minutes, allow whole-minute values from 5 through 30, and apply setting changes only to newly started Sessions.
- [x] Let Admin force-close with a required reason and notification; retain evidence, release the Shop, send late completion to review, and retain a valid late Order with flagged Visit linkage.
- [x] Prepare for future sync with stable IDs, revisions, scoped read caching and safe local draft recovery under DEC-042. Require online acknowledgement for all business writes.
- [x] Capture a trusted Shop coordinate with `High`/`Highest` at 30 m reported accuracy or better and take two precise current Visit readings at least 3 seconds apart. Verify automatically only on timely completion when the live photo and both readings are 0–60 seconds old at evidence capture, each fix is within 50 m with accuracy of 30 m or better, and their centres are no more than 50 m apart. Send mocked, approximate, stale, inconsistent, missing, untrusted, or otherwise failed evidence to review.
- [x] Do not assign Shops to Salesmen: retain the registering User as provenance only and let any active Salesman service any approved, non-archived Shop in the same Tenant.
- [x] Consolidate project instructions and remove stale/superseded documents and legacy workflow metadata as recorded in [documentation staleness](./documentation-staleness.md), including the explicitly confirmed permanent deletion of the ignored Hermes record.

**Acceptance:** all main product/architecture choices identified by the audit are resolved through `DEC-044`; accepted decisions and deliberately deferred capabilities live in the decision log, focused ADRs, current product documents, and `docs/future-enhancements.md`. Contributor instructions are aligned and tracked stale-document cleanup is complete.

## FND-02 — Establish the Firestore foundation

**Priority:** P0

**Dependencies:** completed `FND-01`, [ADR 0006](../../adr/0006-firestore-and-provider-auth.md) and [minimal v1 contracts](./minimal-v1-data-contracts.md)

**Status:** Complete. Local checks and [CI at e267f50](https://github.com/Kargnin/sales-app/actions/runs/49893461456) passed for [PR #20](https://github.com/Kargnin/sales-app/pull/20) on 17 December 2026.

- [x] Replace SQL runtime, migrations, bootstrap, fixture and CI dependencies with one Cloud Firestore path. Keep fresh fixtures in an isolated emulator. Reject hosted targets for test resets. Preserve existing prototype data untouched.
- [x] Separate Express application construction from listening and runtime validation. Importing the app must not bind a port. Fail on missing required runtime configuration and stop the listener and SDK resources cleanly on shutdown.
- [x] Define Tenant-scoped document paths, exact money and server timestamps. Validate referenced records and enforce uniqueness inside Admin SDK transactions. Preserve Shop and Product archive state, location revisions, immutable snapshots and history in the persisted model. Lifecycle commands, live read policies and purge behavior remain with their named tasks.
- [x] Commit default-deny Firestore rules, indexes for implemented queries and isolated emulator setup. Reject direct client writes, anonymous reads and reads of private documents. Do not expose unprotected collections while waiting for FND-04.
- [x] Preserve relevant server regression coverage. Test transaction rollback and contention, Tenant isolation, identity and sole Admin invariants, overlapping Visit Sessions, lifecycle races and concurrent money movements against the implemented commands. Verify repeated transaction callbacks cannot duplicate business effects. ADM-06 owns the complete Order transition matrix.
- [x] Run `npm run typecheck`, affected suites, `npm run build --workspace=server` and `npm run test:emulator --workspace=server`. Exercise the built server's start and shutdown.
- [x] Verify Client, Server and Shared pass in CI, including the emulator suite without hosted credentials. Missing database coverage must fail the required run.

**Local evidence.** 332 tests passed without skips. The 200 Firebase emulator tests passed twice, alongside 46 Shared and 86 Client tests. Typecheck, the server build, Android export, compiled server restart and health checks and a concurrent payment HTTP smoke test passed. The hosted default-deny probe returned HTTP 403. Full hosted checks remain at REL-01.

**Demo.** Follow the [server setup](../../../server/README.md) to run the emulator suite from empty. Check denied client writes and competing payments, then run `npm run test:compiled --workspace=server` after the server build to verify health and shutdown.

**Acceptance:** An independent tester can start from empty, run the documented local emulator suite and demonstrate denied writes, isolation, atomic changes under contention and clean shutdown. The same database coverage passes in CI. No SQL service or prototype import is required. REL-01 owns the protected hosted smoke test.

## FND-03 — Establish authoritative transport contracts and client auth synchronization

**Priority:** P0

**Dependencies:** `FND-01`, `FND-02`

**Status:** Passed independent checks and [CI at `28ae3d3`](https://github.com/Kargnin/sales-app/actions/runs/49906474967). Runtime integrations remain with their named tasks.

- [x] Preserve stable document IDs, server revisions and client submission IDs in shared contracts. Keep editable local drafts distinct from server receipts.
- [x] Define shared runtime schemas for requests, query parameters, success responses, pagination, and a standard error envelope.
- [x] Include trusted Shop location provenance/accuracy and Visit fix timestamps, `evidenceCapturedAt`, `ageAtCaptureMs`, `serverReceivedAt`, per-reading distance, inter-reading separation, permission/mock signals, photo provenance, policy version, and review reasons in the executable evidence contracts.
- [x] Normalize JSON dates and decimal/money representation explicitly.
- [x] Implement the accepted Product/Shop v1 contracts, immutable submitted Order Item snapshots, Shop Reference Location Revisions, Dashboard metrics, and a redacted non-statutory Order Summary DTO; remove unaccepted prototype fields, every tax/invoice field, and legacy stock/status claims from current-scope contracts.
- [x] Define executable Payment contracts with decimal-safe amount, server-derived recording User/time, cumulative paid and outstanding totals, and the three-state Payment Status; do not introduce a Collection DTO or reconciliation state.
- [x] Define executable Refund contracts with decimal-safe amount, server-derived recording User/time, cumulative refunded and refundable totals, the four-state Refund Status, Admin/Salesman write/read projections, and the minimal redacted public summary.
- [x] Define the Admin-only Payment Correction contract with Payment ID, corrected effective amount, required reason, server-derived actor/time, immutable history, no-Refund eligibility, and recalculated projections; do not use paid/repaid booleans, rewrite financial records, or add post-Refund correction.
- [x] Remove role from every member-create/invitation input in v1; derive every post-signup member as Salesman, reject unknown/overposted privilege fields, and expose the sole Administrator separately from manageable Salesmen in response projections.
- [x] Define the Order Status Link contract: the server creates it only after acknowledged submission and returns an environment-correct `shareUrl` only from authorized Order creation/detail responses; generic lists omit the raw token, and no share-attempt, sent, delivered, read, or reminder state enters the v1 transport model.
- [x] Validate API responses at the client boundary. Separate private server records from authorized list and detail data using strict shared read projections.
- [x] Validate the Firebase Product read projection at the client boundary with [snapshot fixtures](../../../client/src/__tests__/lib/productSnapshot.test.ts). Reject malformed data, private fields, ID or Tenant mismatches and responses after logout. Live read policy and Firebase session checks belong to FND-04 and FND-05.
- [x] Define Better Auth session states, private cache ownership and invalidation, and the optional Documenso request and status contracts. Accept recipient email only for explicit signing requests.
- [x] Define the event allowlist and sanitization tests for the original ADM build. DEC-044 governs current reporting. Exclude sensitive data from analytics and error metadata.
- [x] Clear Zustand identity, local credentials, private Query data and mounted form state on logout, account change or terminal authentication failure.
- [x] Distinguish network/transient failures from invalid credentials; never delete valid credentials merely because `/me` is unreachable, and show a connectivity-required state instead.
- [x] Revalidate `docs/onboarding-gotchas.md` against the implemented shared contracts, forms, navigation guards, and Firestore setup; remove superseded recipes, date the result, and retain only reproducible current lessons.
- [x] Add contract/error/auth-state regression tests.

**Integration boundary.** FND-05 extends session cleanup to Firebase grants. ADM-07 and SAL-06 own persisted draft cleanup. No persistent Order draft store existed at FND-03.

**Demo.** Follow the [local walkthrough](../../onboarding-gotchas.md) to register with test data, save a Product, reproduce an edit conflict and restore the session after an API restart. Run the listed tests to exercise field errors, redacted Order projections, rejected refresh and account switching.

**Evidence on 17 December 2026.** Independent QA passed 370 distinct tests across 38 suites without skips, workspace typecheck, server build, compiled health and shutdown checks, and Android and web exports. The complete Client run includes eight Product snapshot fixture tests. See [implementation status](./implementation-status.md) for scope and outstanding checks.

**Acceptance:** client and server consume the same executable wire schemas; field errors survive the API boundary; a network failure does not become a logout or false success; an invalid session clears all authenticated state once.

## FND-04 — Implement consistent authorization and role-safe route guards

**Priority:** P0

**Dependencies:** `FND-01`–`FND-03`

**Status:** Complete. Independent review, local checks and [CI at `837ffaa`](https://github.com/Kargnin/sales-app/actions/runs/49912895692) passed on 17 December 2026.

- [x] Match Firestore read rules to the server policy. Authorize only the required projection for a live session with active Tenant membership. Test anonymous, stale, revoked, wrong-role, cross-Tenant and overly broad queries. Deny all direct writes.
- [x] Define granular permissions and resource policies for current roles, Shop lifecycle actions, Team administration, Products, Visits, Orders, Payments, Refunds, Payment Corrections, and Notifications.
- [x] Add a granular `orders:share` permission and enforce the resource policy on the server: Admin may share any Order in their Tenant; Salesman may share only an Order whose immutable Creator is that User; access to record a Refund on another Order never grants sharing authority. Treat client-side button visibility as UX only.
- [x] Enforce `DEC-031` at the server/database boundary: Tenant signup is the only Admin-creation path, Team commands manage Salesmen only, and no route can create/promote a second Admin or deactivate/delete/demote the sole Admin.
- [x] Deny submitted-Order content mutation for every role and public session; cancellation, fulfilment, Hold, Payment, Refund, and Payment Correction permissions remain named policies rather than generic Order-update authority.
- [x] Require Tenant and resource authorization on all Admin SDK access. Limit Documenso requests to the same Admin or Salesman Creator policy used for manual link sharing.
- [x] Add cross-tenant, inactive-user, creator-provenance, lifecycle-status, and role regression tests for every protected route family.
- [x] Add an Admin route-group guard that blocks rendering and queries until authentication/permissions resolve.
- [x] Add explicit loading and unauthorized states and remove Salesman-to-Admin menu mappings.
- [x] Prepare the same headless guard for the future Salesman route group.
- [x] Verify Client, Server and Shared CI for this change.

**Demo.** Follow [server setup](../../../server/README.md) and run the emulator suite. The rules tests read an active Product, revoke the session and repeat with refreshed credentials. Run `npm run test --workspace=client -- --ci --runInBand SessionFlow` to check wrong-role deep links before any private query, account changes, retry and logout.

**Evidence.** [Independent verification](./implementation-status.md) covered 405 tests without skips. The rules use synthetic sessions in the emulator. FND-05 owns the live Firebase exchange, and ADM-08 owns Documenso requests under the tested sharing policy.

**Acceptance:** unauthorized content cannot mount or query during hydration; server tests prove role plus tenant/resource enforcement; navigation is derived from permissions, not scattered role string checks.

## FND-05 — Integrate Better Auth, Google and Apple

**Priority:** P0

**Dependencies:** `FND-01`–`FND-04`

**Status:** Complete. Independent checks with controlled Google and Apple responses and [CI at `09b1a53`](https://github.com/Kargnin/sales-app/actions/runs/49921444007) passed on 17 December 2026. REL-01 owns hosted OAuth verification.

- [x] Use Better Auth with Expo, Google, Apple and a Firestore adapter. Validate app and web callback configuration in controlled tests. Handle provider cancellation and connection failure with a clear retry path. Remove app passwords, password reset and homegrown authentication tokens.
- [x] Resolve a verified provider identity. Reserve the normalized globally unique email and enforce one Tenant per User. Create the Tenant and sole Admin atomically. Reject ambiguous identity, unverified signup, duplicate membership and arbitrary role fields.
- [x] Bind Salesman-only invitations to the intended verified recipient. Use hashed, expiring, revocable, atomically single-use tokens with resend, plan limits and correct deep links. Directly created members also need verified sign-in before receiving access.
- [x] Exchange a live Better Auth session with active membership for a Firebase custom token on the server. Bind read access to the same session, User and Tenant. A cached or renewed Firebase token cannot outlive that authorization. Invalidate both access paths on sign-out, session expiry, deactivation or closure. Block normal access in the grace period. FND-08 owns the designated closure recovery action.
- [x] Clear Firebase sessions on sign-out, account change or terminal authentication failure. Verify that late snapshots cannot repopulate private caches. The current SDK read uses a single fetch. Clear any future subscriptions at the same boundary.
- [x] Integrate authorized active Product detail reads through the Firebase SDK in React Native. Test provider callbacks, repeated sign-in, protected Admin recovery via provider, invitation replay, wrong recipient, revocation and account switching with controlled provider responses. REL-01 verifies configured providers in each live environment.
- [x] Independently review and retest signup, invitation handling and sign-out if another browser tab changes the verified identity before membership exists.
- [x] Check native synthetic sign-in, signup, restart and Product reads on an Android emulator.
- [x] Verify that a directly created Salesman awaiting first sign-in occupies a plan seat but does not count as active on the Dashboard.
- [x] Verify Client, Server and Shared CI on the final change with the emulator suite and controlled provider responses.

**Demo.** Run the [credential-free checks](../../onboarding-gotchas.md#verify-without-live-credentials) to exercise Better Auth callbacks, membership and Firebase revocation. Follow the [configured provider walkthrough](../../onboarding-gotchas.md#check-a-configured-app) to verify registration, invitation and reconnection once credentials are available.

**Local evidence.** A clean install passed 450 distinct tests across 44 suites without skips, workspace typecheck, server build, compiled startup and shutdown, Android and web exports. See [implementation status](./implementation-status.md) for coverage and release limits.

**Acceptance:** Provider reauthentication returns the same identity and Tenant. An invitation creates at most one Salesman. An inactive or revoked session can neither access protected Firestore data nor execute commands. No parallel credentials or Admin replacement path exists.

## FND-06 — Build durable Visit-evidence media infrastructure

**Priority:** P0 for verified Visits

**Dependencies:** `FND-02`–`FND-04`

**Status:** Complete. Independent checks, including both cancellation races, the Android emulator camera check and [CI at `0a5bb8c`](https://github.com/Kargnin/sales-app/actions/runs/49928965835), passed on 17 December 2026.

- [x] Use a private S3-compatible object store behind a server adapter and a local test fake. Keep metadata in Firestore. Enforce DEC-036 and DEC-043 with an internal purge operation that checks final resolution plus one year, open review, dispute and legal hold, then confirms absence before recording removal. FND-08 owns the scheduled worker.
- [x] Authorize uploads for an Available Shop, validate JPEG content and MIME type, limit bytes to 2 MiB and each axis to 2048 pixels, and re-encode without embedded metadata.
- [x] Separate local drafts from server receipts. Attach the receipt once in a Visit transaction. Require a fresh authorized request for the private photo. Keep local URIs, bucket keys and public download links out of Visit records returned to clients.
- [x] Cover lost acknowledgements, cancellation during an upload or retry, cleanup of abandoned uploads after 24 hours, cross-session retrieval and isolation. Prevent delayed writes from reviving cancelled drafts.
- [x] Verify native live-camera capture, compression, progress, retry, cancellation and local draft cleanup. Test explicit missing-photo reasons. SAL-05 owns the Salesman UI. Product and Shop profile media remain outside v1.
- [x] Verify Client, Server and Shared CI, including the Docker storage test.

**Demo.** From the repository root, run `npm run test:emulator --workspace=server` for the [Visit photo API tests](../../../server/src/__tests__/visit-photos.test.ts), then `npm run test:storage --workspace=server` with Docker running. The [storage check](../../../server/src/__tests__/helpers/testStorage.ts) restarts a loopback S3Mock container, compares the bytes, checks repeatable deletion and rejects versioned storage. See [independent results](./implementation-status.md#fnd-06--private-visit-photos).

**Acceptance:** a different device/session can display saved media; failed or abandoned uploads are recoverable and cleaned up; unauthorized tenant access is rejected.

## FND-07 — Standardize bounded collection queries and idempotent commands

**Priority:** P0 v1 foundation

**Dependencies:** `FND-02`–`FND-04`

**Status:** Complete. Engineering review, 525 local tests, the Android emulator check and [CI at `1c09daf`](https://github.com/Kargnin/sales-app/actions/runs/49937532656) passed.

- [x] Validate and cap page/limit, define stable sort/cursor behavior, and return pagination metadata.
- [x] Add server-side search/status/date filters needed by Admin Shops, Products, Orders, Visits, Team, and Notifications.
- [x] Reuse the submission ID for retries of the same create, payment, refund or lifecycle command. Reject reuse with changed intent. Reconcile unknown outcomes before a retry.
- [x] Use a bounded TanStack Query cache per User and Tenant. Prefetch likely next views with the Firebase JavaScript SDK only after authorization. Do not assume native Firestore persistence. Invalidate on writes, revalidate on reconnect, and clear subscriptions and private data on identity changes. Never queue writes offline.
- [x] Test duplicate requests, cursor boundaries, cache isolation, stale data and account switching.
- [x] Confirm a lost Product response on Android allows an explicit retry without a duplicate.
- [x] Verify Client, Server and Shared CI on the final changes.

**Demo.** Run `npm run test:emulator --workspace=server` to exercise [cursor boundaries](../../../server/src/__tests__/bounded-lists.test.ts) and [ledger retries](../../../server/src/__tests__/order-concurrency.test.ts). Run `npm run test --workspace=client -- --ci --runInBand CatalogAndDashboard queryClient SessionFlow WizardShopFlow` to check duplicate taps, scoped prefetch, account changes and reconnects. Retry IDs are in memory only for unchanged details in the same mounted form. See [implementation status](./implementation-status.md#fnd-07--pagination-retries-and-read-caching).

**Acceptance:** no primary list requires loading a whole tenant dataset; repeating an acknowledged mutation with the same key does not duplicate business effects.

## FND-08 — Implement governed retention, offboarding, and Tenant closure

**Priority:** P0 before production

**Dependencies:** `FND-02`, `FND-04`–`FND-06`; `DEC-036` and [`ADR 0004`](../../adr/0004-governed-retention-and-erasure.md)

**Status:** All 549 local tests passed across 53 suites without skips. Independent compiled verification passed. CI pending.

- [x] Use the Firestore model and private object adapter for server-owned eligibility, claims, retries, receipts and coordinated erasure.
- [x] Build one server-owned Retention and Erasure Module; clients may request only authorized permanent offboarding or Tenant closure and may never nominate arbitrary records, purge dates, legal holds, or storage keys.
- [x] Retain Orders, Payments, Refunds, and minimal explanatory audit history throughout an active Tenant; keep Notifications as removable operational projections rather than audit authority.
- [x] Derive raw Visit photo/precise-GPS `purgeAfter` from final automatic/Admin review resolution plus one year. Recheck open review, dispute, and explicit legal hold at execution and retain only the accepted non-reconstructive evidence summary after purge.
- [x] Keep reversible Salesman deactivation separate from terminal permanent offboarding. On either state, deny access and revoke sessions immediately; on permanent offboarding, also revoke invitations/credentials and pseudonymize personal identity while preserving opaque provenance. Never offer permanent offboarding for the sole Admin of an active Tenant.
- [x] Implement Tenant closure as one guarded Admin command with a restricted 30-day grace/cancel path, followed by final access/token revocation, User pseudonymization, and coordinated erasure. Seal only records carrying an explicit applicable legal category/basis and retention end/review date, outside normal product/API access.
- [x] Run a bounded, concurrency-safe, idempotent worker that claims eligible work, rechecks holds, coordinates Firestore redaction/deletion and provider record cleanup, public-token revocation and object deletion, retries partial failures, and records a minimal receipt without deleted personal/evidence data.
- [x] Document proposed [backup and recovery limits](../../../server/README.md#proposed-production-recovery-limits), keep receipts beyond the supported restore window and block startup on a marked restore until replay succeeds. Hosted approval, configuration and rehearsal remain at REL-01.
- [x] Add clock-controlled tests for the one-year and 30-day boundaries, review/hold/purge races, duplicate worker runs, partial object-store failure, cross-Tenant/role bypass, temporary reactivation versus terminal offboarding, closure cancellation, legal-seal expiry, and restore replay.
- [x] Cover replay of identities predating membership, expired obligations with active holds and hourly rechecks for blocked work using synthetic fixtures.
- [x] Confirm the independent compiled walkthrough and startup lock for incomplete restore data.
- [x] Verify [Client, Server and Shared CI at `8a470df`](https://github.com/Kargnin/sales-app/actions/runs/49940854676) before ADM-00.

**Demo.** Run `npm run test:emulator --workspace=server` to exercise [identity replay](../../../server/src/__tests__/identity-erasure.test.ts), [Tenant cleanup and seals](../../../server/src/__tests__/tenant-erasure.test.ts) and [worker scheduling and recovery](../../../server/src/__tests__/retention-worker.test.ts). Run `npm run build --workspace=server` and `npm run test:compiled --workspace=server` for the synthetic restore lock and replay check. See [implementation status](./implementation-status.md#fnd-08--retention-offboarding-and-tenant-closure) for evidence and limits.

**Acceptance:** normal routes and cascades cannot bypass policy; access loss is immediate; irreversible work waits for the correct boundary; retrying purge is harmless; raw evidence disappears from every live store when eligible; sealed records are inaccessible and expire deliberately; and backup restoration cannot resurrect purged data into product access.

---

# Milestone B — complete the Admin experience

## ADM-00 — Establish the Order transition kernel needed by Shop safety

**Priority:** P0; first Admin domain task

**Dependencies:** completed `FND-01`–`FND-08`

- [x] Create the first narrow Interface of the Order Lifecycle Module around allowed transitions and cancellation of open Orders when a Shop is rejected.
- [x] Delegate Shop-rejection Order changes to that Interface in one Tenant-scoped, idempotent transaction. Test concurrent commands.
- [x] Return a typed cancellation count that the Shop Lifecycle Module can use without knowing Order storage details.
- [x] Reuse the Order lifecycle and its cancellation logic for `ADM-06`. Keep inventory outside this workflow.
- [x] Verify Client, Server and Shared [CI at `4d51abf`](https://github.com/Kargnin/sales-app/actions/runs/49943816909).

**Demo.** Run `npm run test:emulator --workspace=server`. The [Shop rejection suite](../../../server/src/__tests__/shop-rejection.test.ts) exercises the normal zero-Order case, then uses synthetic Orders to verify pre-dispatch cancellation, payment history, refunds, revenue and competing commands. See the [implementation notes](./implementation-status.md#adm-00--order-cancellation-on-shop-rejection).

**Acceptance:** Shop code no longer queries or mutates Orders directly; rejected-Shop Order effects have one tested transition path that `ADM-06` deepens rather than replaces.

## ADM-01 — Secure and centralize the Shop lifecycle

**Priority:** P0

**Dependencies:** `FND-01`–`FND-04`, `ADM-00`

**Status:** Independent review, 422 local tests and [CI at `2ac5579`](https://github.com/Kargnin/sales-app/actions/runs/49945318212) passed.

- [x] Create a Shop Lifecycle Module for create, approve, reject, edit details, archive, and restore, with named endpoints/commands consuming the archival persistence owned by `FND-02`.
- [x] Remove `status` from generic update input and enforce allowed transition source states.
- [x] Require and retain a rejection reason. Allow authorized correction of rejected Shop details and explicit `rejected → pending_approval` resubmission on the same Shop.
- [x] Apply the accepted rejection effects to open Orders through the Order Lifecycle interface.
- [x] Replace hard delete with archive/soft-delete and preserve Visits, Orders, Payments, and audit history. Only the governed `FND-08` path may later redact or erase data under `DEC-036`.
- [x] Store archival separately from approval. Exclude Archived Shops from new Visit/Order selection, keep existing Orders independent, and restore the prior approval state.
- [x] Write typed domain/outbox events in the same Firestore transaction as the Shop change, then deliver Notification projections through an idempotent bounded dispatcher.
- [x] Add lifecycle, concurrency, tenant, history-retention, and bypass regression tests.
- [x] Verify Client, Server and Shared [CI at `2ac5579`](https://github.com/Kargnin/sales-app/actions/runs/49945318212).

**Demo.** Run `npm run test:emulator --workspace=server`. The [Shop lifecycle suite](../../../server/src/__tests__/shop-lifecycle.test.ts) registers a Shop as a Salesman, rejects it as Admin, then corrects and resubmits it as the same Salesman. Follow the same ID through approval and check the original rejection reason in the audit history. The suite also archives an approved Shop, collects the balance on an existing Order and restores the Shop for a new Order. The [event suite](../../../server/src/__tests__/shop-events.test.ts) interrupts notification delivery and retries it. See [implementation notes](./implementation-status.md#adm-01--shop-lifecycle).

**Acceptance:** there is exactly one server path for each Shop transition; generic edit cannot change lifecycle state; archiving never erases historical transactions or cancels existing Orders; restore makes the Shop available under its prior approval state.

## ADM-02 — Build the Admin notification inbox foundation

**Priority:** P0 Admin milestone

**Dependencies:** `FND-03`, `FND-04`, `FND-07`; event shape coordinated with `ADM-01`

**Status:** Engineering review, 582 local tests, web and Android emulator checks and [CI at `0aaa7b8`](https://github.com/Kargnin/sales-app/actions/runs/49950060908) passed.

- [x] Add paginated notification list, unread count/badge, mark-one/read-all, empty/error states, and refresh behavior.
- [x] Add typed related-entity/deep-link metadata and route resolution.
- [x] Exclude inactive recipients and deduplicate domain-event delivery.
- [x] Treat Notification rows as operational projections rather than audit history; support bounded cleanup and Tenant-closure erasure without deleting the source audit event.
- [x] Make the dashboard/header bell open the inbox.
- [x] Defer push delivery behind the same delivery interface if needed, but keep the database inbox durable.
- [x] Verify Client, Server and Shared [CI at `0aaa7b8`](https://github.com/Kargnin/sales-app/actions/runs/49950060908).

**Demo.** Open the Admin bell in a session with a pending Shop notice. Choose **Review shop**, return to Notifications, mark one notice read, then use **Mark all as read**. Refresh the inbox in a second session. Later deliveries remain unread. The [client tests](../../../client/src/__tests__/features/Notifications.test.tsx) cover navigation and retries. The [API suite](../../../server/src/__tests__/inbox.test.ts) checks isolation, pagination and cleanup. ADM-03 adds the review queue and decision controls.

**Acceptance:** an Admin sees the pending-Shop notification in a real inbox, the bell/unread state remains consistent across refreshes/devices, and the typed destination is ready for `ADM-03` to connect to the review screen.

## ADM-03 — Implement the Shop approval queue and review workflow

**Priority:** P0 for Admin milestone

**Dependencies:** `ADM-00`–`ADM-02`

**Status:** Independent local review, 596 tests and the Android emulator walkthrough passed. [CI at `18119ae`](https://github.com/Kargnin/sales-app/actions/runs/49953955311) passed after rerunning the Client job.

- [x] Add pending count/filter and a dedicated approval queue.
- [x] Build detail review with every accepted v1 Shop field plus trusted-location evidence, creator, and lifecycle history; do not show deferred profile media.
- [x] Confirm approval and rejection, require a reason for rejection, handle conflicts and show the result.
- [x] Show rejection reason and history, and support the later Salesman correction/resubmission deep link without creating a duplicate Shop.
- [x] Replace the Shop list's incorrect “Review Approval” Order action with the real review route; leave genuine New Order entry-point repair to `ADM-07`.
- [x] Ensure the Salesman receives a correctly linked approval/rejection notification for the later client.
- [x] Verify Client, Server and Shared [CI at `18119ae`](https://github.com/Kargnin/sales-app/actions/runs/49953955311).

**Demo.** Open **Review shops** on the Dashboard or **Pending approvals** in Shops. Select **Review shop** for a pending Shop. The same action in Notifications goes directly to that review. Review the registrant, location evidence and history, then reject with a reason. In the [emulator example](../../../server/src/__tests__/shop-review.test.ts), the registering Salesman corrects the location and resubmits the same Shop. Approve it on the new version. Both decision notices point to that Shop. The example also races two Admin sessions and checks that only one decision commits.

**Acceptance:** Admin can review, approve, or reject a pending Shop end to end; double/concurrent action is handled; the Shop and related Orders/notifications reflect one coherent result.

## ADM-04 — Finish Shop create, edit, detail, list, native map, and archive UX

**Priority:** P0 Admin milestone

**Dependencies:** `FND-03`, `FND-07`, `ADM-01`

**Status:** Independent local review, 620 tests, the Android emulator walkthrough and [CI at `e609fb1`](https://github.com/Kargnin/sales-app/actions/runs/49957938232) passed.

- [x] Implement the accepted [minimal v1 Shop contract](./minimal-v1-data-contracts.md#shop-v1): name, normalized primary phone, nullable one-line address, and mandatory complete reference-location proposal; remove or hide every unaccepted prototype field.
- [x] Persist the optional one-line address without flattening or inventing city/state/PIN fields; keep it distinct from location evidence.
- [x] Require a valid coordinate proposal for every new Shop; never fabricate coordinates. Model permission denied, unavailable GPS, manual pin, and explicit retry.
- [x] Replace Expo `Location.Accuracy.Balanced` with `High`/`Highest`; capture and retain source/reported accuracy instead of treating the requested tier as proof. See [Expo SDK 56 Location](https://docs.expo.dev/versions/v56.0.0/sdk/location/).
- [x] Normalize primary phone to E.164 and validate the complete location union, coordinate range, reported accuracy, fix time, permission precision, mocked signal, and source. Keep manual/geocoded proposals untrusted; derive trust only after Admin confirmation of qualifying evidence at 30 m accuracy or better.
- [x] Store location proposals as immutable Revisions, reset trust on replacement, and make historical Visits retain the exact Revision used for verification.
- [x] Support intentional nullable field clearing.
- [x] Remove or hide Shop profile image, owner name, additional owners/contacts, structured address, and other fields excluded by the accepted contract.
- [x] Make all CTA/copy status-aware, including pending/approved/rejected/archived.
- [x] Add bounded search/filter/sort and virtualized list behavior. On native, retain the embedded map and add marker clustering/viewport queries only as scale requires; render only the active list or map view.
- [x] On web, remove or hide the Map view toggle, full-map/expand-map picker actions, and coordinate-only map placeholder. Keep non-map Shop list/search/detail, address, coordinates, reference-location source/trust/evidence, and an external Open in Maps action.
- [x] Let web create/edit satisfy the mandatory reference-location proposal without an embedded map, using a supported current-device capture that meets the accepted evidence contract, geocoded text, or explicit manual coordinate entry. Never depend on a draggable pin or treat manual/geocoded coordinates as trusted.
- [x] Add client workflow tests for create/edit/archive, location-source/trust/revision behavior, denied-location failures, native map behavior, and the web non-map path. Assert that web exposes neither misleading map controls nor a fake map surface.
- [x] Verify Client, Server and Shared [CI at `e609fb1`](https://github.com/Kargnin/sales-app/actions/runs/49957938232).

**Demo.** In Shops, choose **Register Shop**, supply a name and phone with country code, then enter coordinates. On Android also try **Use current location** or **Pick on map**. Save and open the Shop. Use **Confirm location** to confirm the displayed revision. A manual pin stays untrusted. Edit the address and replace the location. Check that the new revision awaits its own confirmation. Archive the Shop, find it with **Include archived**, then restore it. See the [server checks](../../../server/README.md#shop-location-confirmation) and [verification record](./implementation-status.md#adm-04--shop-administration-and-location-evidence).

**Acceptance:** every accepted v1 Shop field round-trips without silent mutation; all new Shops have a real reference location; trust and history invariants hold; no deferred prototype field leaks into the form/API; no CTA navigates to a missing route or contradicts Shop state. Native keeps its functional map; web completes the same non-map Shop administration and location-evidence work without advertising an embedded map.

## ADM-05 — Complete Product catalog setup

**Priority:** P0 Admin milestone

**Dependencies:** `FND-01`, `FND-03`, `FND-07`

**Status:** Independent checks passed locally, including 648 tests across 63 suites and Android emulator and web walkthroughs. [Client, Server and Shared CI](https://github.com/Kargnin/sales-app/actions/runs/49962419381) passed.

- [x] Implement the accepted [minimal v1 Product contract](./minimal-v1-data-contracts.md#product-v1): one sellable offering/pack with a unique active name and decimal-safe INR selling price, plus server-owned version/provenance/archive fields.
- [x] Remove legacy `stockQuantity` from the clean baseline and remove/hide derived availability badges/sorting, editable stock controls, and “Check Availability” actions across shared schemas/types, server Product projections, client forms/cards/selectors, fixtures, and tests; never treat prototype values as inventory truth.
- [x] Persist and return every accepted current-scope field; remove or hide prototype fields that have no accepted meaning.
- [x] Remove or hide Product image, SKU, category, unit, description, tax, physical attributes, and other fields excluded by the accepted contract; tax may return only if the complete [`FUT-10`](../../future-enhancements.md#fut-10--statutory-invoicing-and-tax-model-discovery) model is promoted.
- [x] Complete detail actions, validation messages, empty/error states, and named archive/restore behavior; remove the normal Product hard-delete path.
- [x] Add bounded catalog search/filter/sort and client/server integration tests.
- [x] Verify Client, Server and Shared CI before merge.

**Demo.** In Catalog, choose **Add Product**. Save a unique name and `125.5`, verify ₹125.50, then edit the price and archive it. Choose **Include archived** to find the original. Create another Product with the same name. Restoring the original must report a conflict until the active Product is renamed. Restore and confirm the edited price. The [server walkthrough](../../../server/README.md#product-catalog) verifies that submitted Orders keep their original price.

**Acceptance:** create/edit/detail/list/archive round-trip the accepted Product contract with decimal-safe prices; historical Order Item snapshots remain unchanged after Product edits; no deferred field or stock-availability claim appears in current interfaces; Product behavior is covered by workflow tests.

## ADM-06 — Deepen and secure the Order lifecycle backend

**Priority:** P0

**Dependencies:** `FND-01`–`FND-04`, `FND-07`, `ADM-00`, `ADM-01`, `ADM-05`

**Status:** Independent engineering review, 696 local tests and [CI at `aba15c6`](https://github.com/Kargnin/sales-app/actions/runs/49966469831) passed. Hosted Documenso checks remain at REL-01.

- [x] Deepen the Order Lifecycle Module started in `ADM-00` and keep HTTP handlers thin.
- [x] Accept Product/quantity intent and intake method; derive prices, immutable Creator, Tenant, line subtotals, and the commercial Order total on the server without accepting, calculating, storing, or returning tax fields.
- [x] Query only the unique requested Product IDs as one bounded set and deterministically reject duplicates, missing Products, and cross-tenant Products.
- [x] Replace mixed `salesmanId`/`orderSource` semantics with immutable Creator, controlled in-person/phone Intake Method, and optional Visit linkage in the clean baseline and contracts; add no prototype conversion path and never attribute an Admin Order to a Salesman.
- [x] Remove the overloaded `confirmed` status from the clean baseline so Retailer acceptance, Admin review, and fulfilment are never represented by the same state or copy.
- [x] Link Orders to Visits when present and atomically create an independent Visit Review Hold only for `review_required` Visit Attempts; direct phone and accepted-Visit Orders bypass routine Admin approval.
- [x] Release only the Visit Review Hold when Admin accepts the Visit, preserve every other hold, and do not add a broad `autoApproveOrders` setting to the initial model.
- [x] On Visit rejection, transactionally resolve the Visit Review Hold and create an Order Review Hold with no fulfilment gap; retain both histories.
- [x] Implement an explicit, idempotent Admin release-for-fulfilment command with a required reason; when Admin instead chooses cancellation from Order Review Hold, delegate to the same Admin Cancellation command below. Resolve only the Order Review Hold and preserve the rejected Visit and all unrelated holds.
- [x] Implement one direct Admin Cancellation command for any Not Started, Preparing, or Ready for Dispatch Order regardless of Retailer-window expiry; require reason, preserve every Payment/Hold/request/audit record, block Salesmen and public callers from this command, and make dispatch/cancellation mutually exclusive under optimistic concurrency.
- [x] Replace the single overloaded Order status with separate Order outcome, fulfilment, Holds, Payment Status, and Refund Status axes in the clean baseline and fresh fixtures; do not import legacy `pending_approval`, `confirmed`, `cancelled`, `dispatched`, or `delivered` rows.
- [x] Enforce Admin-only named fulfilment commands for Not Started → Preparing → Ready for Dispatch → Dispatched → Delivered, block advancement under any active Hold, and record actor/time history.
- [x] Enforce submitted-Order immutability: expose no generic content/line update, reject mutation attempts for every role, keep Product snapshots definitive, and route corrections only through an authorized whole-Order cancellation followed by independent creation.
- [x] Add an optimistic-concurrency-safe Correct Fulfilment State command requiring reason and explicit confirmation; retain the superseded event plus correction actor/time and never invoke payment/refund compensation implicitly.
- [x] Let authorized Admins and Salesmen record Payments; derive Tenant, recording User, and server time, enforce `0 < amount ≤ current outstanding balance` against the transactionally current total, then update cumulative paid amount, outstanding balance, and Unpaid/Partially Paid/Paid status atomically with idempotency and concurrency protection.
- [x] Block every new Payment after cancellation. Let any active same-Tenant Admin or Salesman record actual repayment on any Cancelled Order through one or more immutable Refunds without assignment, approval, reconciliation, Visit, or evidence; derive Tenant, recording User, server time and status, and atomically enforce `0 < amount ≤ current refundable balance` with decimal-safe arithmetic, idempotency, and concurrency protection.
- [x] Implement Admin-only Correct Payment before the first Refund: derive Tenant/Admin/time, replace only the selected Payment's effective amount projection including zero, require a reason, preserve immutable original/Correction history, enforce a non-negative corrected amount and cumulative effective Payments no greater than the Order total, and atomically recalculate paid/outstanding amount, Payment Status, and—on a Cancelled Order—refundable balance and Refund Status without changing other Order axes.
- [x] Permanently reject Payment Correction after the first Refund and reject every Refund edit, void, delete, or reversal at all times in v1; serialize Correct Payment against the first Refund so concurrent commands have one winner, and keep richer settlement exceptions in [`FUT-08`](../../future-enhancements.md#fut-08--post-refund-financial-correction-discovery).
- [x] Encode the 24-hour maximum policy with atomic server-time/state eligibility: direct cancellation before fulfilment starts, Cancellation Request after start and before dispatch, and no Retailer cancellation at/after dispatch or expiry.
- [x] Create the Cancellation Request and independent Cancellation Hold atomically; block every fulfilment transition while held, keep timely requests actionable after expiry, and implement reason-required idempotent Admin approval/rejection without clearing unrelated holds.
- [x] Apply the same cancellation-independent Refund model to Retailer direct cancellation, approved Cancellation Requests, Visit-review cancellation, and direct Admin Cancellation; do not auto-refund or introduce inventory side effects.
- [x] Add idempotency, typed domain events, a minimal public DTO, secure token lifecycle, and presumed-acceptance summary/tracking/cancellation semantics without a confirm action. Create the Order Status Link only after acknowledged submission, derive its environment-correct `shareUrl` on authorized creation/detail reads, and omit the raw token from generic Order lists and logs.
- [x] Verify DEC-022 after cancellation. Both an Unpaid and a Partially Paid Order must leave Pending Collection while preserving Payment Status and showing any Refund due.
- [x] Provide a separate idempotent Documenso signing request for an acknowledged Order, limited to its Tenant Admin or Salesman Creator. Bind it to that Order's immutable, non-statutory summary. Keep the signing link and recipient email out of lists, Retailer status responses, logs and analytics. Use authenticated provider results for status. No automatic email or signing dependency during Order creation.
- [x] Test unauthorized requests, duplicate requests, declined or expired signatures, failed provider calls and repeated status updates. Verify signing never changes the Order, Holds, money or cancellation clock.
- [x] Add state-machine, submitted-content immutability, no-partial-cancellation, double-payment, post-cancellation Payment rejection, pre-Refund Payment Correction/history/recalculation, Correction-versus-first-Refund race, post-Refund correction rejection, partial/double/over-limit Refund, Payment/Refund race, retry, cross-tenant, public Refund redaction, provenance, cancellation, hold-composition, 23:59 request/late-review, dispatch-race, Visit-rejection handoff, Order release/cancel, rejection-resume, inventory-independence, and no-tax-contract tests.
- [x] Complete independent engineering review and testing of the integrated backend.
- [x] Verify Client, Server and Shared [CI at `aba15c6`](https://github.com/Kargnin/sales-app/actions/runs/49966469831).

**Demo.** Follow [submission and ledger](../../../server/README.md#order-submission-and-ledger) and [lifecycle commands](../../../server/README.md#order-lifecycle) in the emulators. Submit two packs at ₹125.50 by phone, confirm the ₹251.00 total and record ₹100.00 collected. Cancel with a reason before dispatch. Verify zero outstanding collection and ₹100.00 due back until an explicit Refund. No signature is required. The [optional signing demo](../../../server/README.md#optional-order-signing) uses synthetic data and intercepted Documenso responses.

**Acceptance:** invalid transitions are impossible; concurrent or repeated Payment/Refund/Correction commands cannot overpay, accept a Refund above the then-current refundable balance, corrupt totals, or duplicate a ledger entry; the first Refund closes every correction path; cancellation immediately exposes any repayment due without rewriting collection history; Order capture remains independent of the legacy Product stock field; public responses contain only approved fields.

## ADM-07 — Build the complete Admin Order workflow

**Priority:** P0 for Admin milestone

**Dependencies:** `ADM-05`, `ADM-06`

**Status:** Independent review and 727 local tests passed. After the navigation fix and three new regressions, [CI at `abffe0b`](https://github.com/Kargnin/sales-app/actions/runs/49970382416) passed all 730 tests.

- [x] Replace Orders placeholder with bounded list, filters, search, fulfilment/payment/refund indicators, empty/error/loading states, and detail navigation; provide Paid, Partially Paid, Unpaid, Pending Collection, Refund Due, Partially Refunded, and Refunded filters on this same list without separate Collection or Refund screens.
- [x] Build Shop selection, searchable product selection, quantity controls, a deliberate final review that explains post-submission immutability, server-priced totals, validation, and submission.
- [x] Derive and display the signed-in Admin as Creator, require the actual intake method, leave Visit/Salesman empty for a direct Admin phone Order, and prevent client-selected creator attribution.
- [x] Complete Order detail with line items, creator/intake/Visit provenance, status timeline, separate Payment and Refund timelines, allowed next actions, and event feedback.
- [x] Never show submitted-content edit or partial-cancellation controls; when policy permits correction, guide Admin through whole-Order cancellation and a separately reviewed new submission without mutating the original.
- [x] Add a reason-required Admin Cancel action for every pre-dispatch Order, including those outside the Retailer window or with Payments; show an explicit dispatch boundary, resulting refund follow-up, confirmation, conflict, and audit feedback.
- [x] Show each independent hold and its reason without presenting Visit review as Retailer or general Order approval.
- [x] Present the five-stage fulfilment timeline and only the currently permitted Admin action; label Dispatched as physical warehouse departure/pickup.
- [x] Add a separate high-friction correction action with current/target stage, downstream-effect warning, mandatory reason, confirmation, and success/conflict feedback; do not present ordinary backward actions.
- [x] Add the Order Review Hold queue with linked Visit rejection evidence and explicit reason-required release/cancel actions.
- [x] Add a bounded Cancellation Request queue/detail action with prior fulfilment state, hold visibility, reason-required approve/reject actions, audit history, notification, and conflict feedback.
- [x] Replace all `/orders/new` dead links with the real flow and preserve draft/navigation intent.
- [x] Restore only Product IDs and quantities for the same authorized User and Tenant from app-private mobile storage. Label the draft as unsent. Recheck Shop, Products and prices before explicit submission. Clear on discard, acknowledgement, account change or logout. Test restart and interrupted requests.
- [x] Handle price changes and duplicate submission without losing the draft; do not show stock conflicts or availability promises.
- [x] Verify Client, Server and Shared [CI at `abffe0b`](https://github.com/Kargnin/sales-app/actions/runs/49970382416).

**Demo.** From an approved Shop, start **New Order**. Choose **Phone** and two units of a ₹125.50 Product. Review the server total of ₹251.00 before placing the Order. Find it under Orders, advance to Preparing and check the history. For a separate synthetic attempt, follow the [lost-response walkthrough](../../../server/README.md#review-and-recover-an-order) and choose **Check submission** before any retry. Use [the detail tests](../../../client/src/__tests__/features/OrderDetail.test.tsx) to exercise cancellation requests, corrections and independent Holds. ADM-08 adds money entry and sharing controls.

**Acceptance:** Admin can create, find, view, and validly advance an Order end to end; every CTA is permission/state-correct; stale-price and retry cases have deliberate UX.

## ADM-08 — Add Admin Payment/Refund controls, Order Summary, and secure sharing

**Priority:** P0 Admin milestone

**Dependencies:** `ADM-06`, `ADM-07`

**Status:** Independent review, 750 local tests, the Android emulator walkthrough and [CI at `2928a54`](https://github.com/Kargnin/sales-app/actions/runs/49973193885) passed.

- [x] Build a simple Payment control on Order detail: default and cap the amount at the current outstanding balance, provide Paid in Full, allow editing to a smaller positive amount, and show the resulting status immediately after server acknowledgement.
- [x] Show cumulative paid amount, outstanding balance, Payment history, recording User/time, controlled Payment method, optional reference/notes, and concurrent-update errors; Partially Paid uses a text label plus yellow indicator rather than colour alone.
- [x] Filter Pending Collection to Unpaid and Partially Paid Orders with a positive collectible balance. Exclude Cancelled Orders. Keep this on the existing list.
- [x] On Cancelled Orders, show collected, refunded, and refundable amounts plus Not Required/Due/Partially Refunded/Refunded; provide a partial/full Refund control defaulted and capped at the current refundable balance, allow a smaller positive amount, and show recorder/time, controlled method, optional reference/notes, and concurrent-update errors in a separate history.
- [x] Keep Refund follow-up on the normal Order list/detail through status indicators and filters; do not build a separate Refund entity screen, approval/reconciliation action, or queue, and never hide the original Payment history.
- [x] Before the first Refund, let Admin select a Payment, enter its corrected effective amount including zero plus a mandatory reason, and review original/effective values and immutable Correction history; hide the action permanently after the first Refund and never present a Correction as money returned.
- [x] Generate the authenticated Admin preview/print/share controls for a stable Order Summary built from immutable item snapshots and public-safe current statuses; use the Order reference only, display “Not a tax invoice,” and include no invoice numbering or tax field. `RET-02` owns the public Retailer page.
- [x] After acknowledged submission, let Admin repeatedly copy or share the server-provided Order Status `shareUrl` for any same-Tenant Order through the mobile share sheet or explicit web copy control. Do not claim or store sent/delivered/read proof, share-attempt audit, reminders, provider state, or retries, and do not make sharing gate Order validity or move, pause, or restart the 24-hour cancellation clock.
- [x] Offer an optional “Request signature” action on the acknowledged Order. Ask for recipient email only for that action, explain its use, and let the Admin share the separate Documenso link manually. Display request progress, outcome and retry without changing the Order or requiring a signature.
- [x] Verify Client, Server and Shared [CI at `2928a54`](https://github.com/Kargnin/sales-app/actions/runs/49973193885).

**Demo.** Open a synthetic ₹251.00 Order. Record a ₹100.00 Payment, correct the effective amount to ₹120.00 with a reason and verify the ₹131.00 outstanding balance. Cancel before dispatch. Record part of the Refund, check that corrections are locked, then record the balance. Open **Preview and print** to check the summary. Test copy and the native chooser only with a synthetic Order. The [signing tests](../../../client/src/__tests__/features/OrderSigning.test.tsx) use controlled responses. The public Retailer page belongs to RET-01 and RET-02.

**Acceptance:** Admin can record and inspect partial/full Payments and Refunds directly; before the first Refund, Correct Payment preserves immutable history, recalculates every affected projection, and reports stale races; after the first Refund, no Payment/Refund correction action exists. Payment/Refund statuses and filters remain correct without a reconciliation workflow; Order Summary values match the authoritative Order, it is visibly non-statutory, and the shared link contains neither internal nor tax/invoice data. Manual sharing is available only after acknowledgement, is repeatable, records no delivery claim, and leaves Order validity and cancellation timing unchanged.

## ADM-09 — Complete Team management

**Priority:** P0 Admin milestone

**Dependencies:** `FND-04`, `FND-05`, `FND-07`, `FND-08`

**Status:** Independent local review, affected tests and the Android emulator walkthrough passed. [Client, Server and Shared CI](https://github.com/Kargnin/sales-app/actions/runs/49975505861) passed.

- [x] Add paginated/searchable member list, detail, status, and invitation state.
- [x] Show the sole Administrator separately as read-only identity information; make the searchable/filterable manageable list Salesmen-only, with accurate active/inactive grouping.
- [x] Implement Salesman invite, resend, revoke, copy/share, expired/consumed feedback, and plan-limit handling; remove Admin role selectors and Admin invite/create affordances.
- [x] Add reversible Salesman activate/deactivate/edit controls plus a separately confirmed irreversible permanent-offboarding action. Both revoke access immediately; only permanent offboarding pseudonymizes personal details and it never applies to the sole Admin of an active Tenant.
- [x] Replace console-only failure paths with inline/toast recovery.
- [x] Keep direct Salesman creation and invitation as separate allowed paths, but make both enforce server-derived `salesman`, same-Tenant membership, plan limits, and verified provider sign-in; explicitly reject `{ role: 'admin' }` and other privilege overposting.
- [x] Verify Client, Server and Shared CI before merge.

**Demo.** In Team, select **Add Salesman** and **Add directly instead** with a synthetic provider identity. Find the profile under **Pending**, edit its phone number and deactivate it. Reactivate it and verify that first sign-in is still required. Use a different test identity to create an invitation, replace its link, then revoke it and check the seat count. Exercise permanent offboarding only on an expendable emulator profile. See the [server demo](../../../server/README.md#team-demo) and [verification record](./implementation-status.md#adm-09--team-management).

**Acceptance:** the sole Admin can manage the complete Salesman lifecycle safely but cannot mutate Admin cardinality; every link is environment-correct and single-use; inactive Salesmen immediately lose access; reversible deactivation retains reactivation, terminal offboarding preserves only opaque provenance, and direct/concurrent privilege/cardinality bypasses fail server-side.

## ADM-10 — Build Admin Visit history and review

**Priority:** P0 Admin milestone

**Dependencies:** `FND-03`, `FND-07`, `FND-08`, `ADM-06`

**Status:** Independent engineering review, 782 local tests and the Android emulator walkthrough passed. [CI at `0f9fab0`](https://github.com/Kargnin/sales-app/actions/runs/49978462930) passed after a Client rerun.

- [x] Verify the [capture window](../../../server/src/__tests__/visit-evidence.test.ts), on-time completion with and without an Order, and late completion after expiry or force-close. An active Session cannot be approved or counted as verified.
- [x] Add paginated Visit list with date, Salesman, Shop, verification status, and filters.
- [x] Add a tenant-safe Visit-detail API/projection and UI with distance/evidence/notes/order linkage and clear verified/unverified semantics. Native may render the evidence on an embedded map; web presents the coordinates and evidence without one and offers an external Open in Maps action.
- [x] Add a review queue showing the trusted Shop reference/source/accuracy, both Visit readings and their consistency, each distance, reported accuracy, fix timestamp and age at capture, evidence-capture/server-receipt times, permission/mock signals, live-camera photo provenance, policy version, notes, and failure reasons; let Admin accept or reject without labelling manual acceptance as GPS-verified.
- [x] On Visit acceptance, atomically release only its linked Orders' Visit Review Holds and surface any remaining holds.
- [x] On Visit rejection, atomically hand each linked Order from Visit Review Hold to Order Review Hold, preserving history and notifying the relevant Admin/Salesman views.
- [x] On automatic acceptance or final Admin approve/reject, record the final resolution time and server-derived one-year evidence `purgeAfter`; keep open review/dispute/legal holds visible to the retention policy without exposing purge controls in ordinary review UI.
- [x] Let Admin force-close an active Session with reason/audit/notification and review late completion or Order linkage without reopening the Session.
- [x] Correct notification entity links and add authorization tests.
- [x] Complete independent review, testing and local acceptance.
- [x] Verify Client, Server and Shared [CI at `0f9fab0`](https://github.com/Kargnin/sales-app/actions/runs/49978462930).

**Demo.** Follow the [local API walkthrough](../../../server/README.md#admin-visit-history-and-review) with synthetic Salesman requests to start a qualifying Visit and finish it on time. Confirm automatic verification and its resolution timestamp. Repeat with a missing photo, complete with an Order, and choose **View visit** on the Admin notification. From the Dashboard, select **View all** under **Recent visits**, then **Review queue**. Reject the Visit and verify the Order remains open for its own decision. Force-close a separate Session and submit late work to confirm manual review without reopening it.

**Acceptance:** Admin can trace a Visit to the right Shop, Salesman, evidence, and Order without exposing another tenant's data; final resolution starts the accepted evidence window exactly once and a hold prevents purge without changing the recorded decision.

## ADM-11 — Make the dashboard truthful and actionable

**Priority:** P0 Admin milestone

**Dependencies:** `ADM-03`, `ADM-07`, `ADM-10`

**Status:** Independent engineering review, 792 local tests and the Android emulator walkthrough passed. Client, Server and Shared passed [CI at `edb434d`](https://github.com/Kargnin/sales-app/actions/runs/49980180695).

- [x] Define each metric's time range, inclusion rules, trend comparison, and role meaning.
- [x] Derive Salesman performance only from factual Salesman Creator/Visit rules; exclude Admin-created Orders and do not infer credit from Shop registration or mutable source labels.
- [x] Align server response, client type, labels, and empty states; remove constants presented as live trends.
- [x] Wire New Order, View All, pending approvals, recent Orders, and recent Visits to real screens.
- [x] Add dashboard contract and rendering tests.
- [x] Verify Client, Server and Shared CI before merge.

**Demo.** Open an empty business and confirm the [Dashboard metrics](../../../server/README.md#dashboard-metrics) start at zero. With synthetic data, use **Review shops**, then open a recent Order and a recent Visit. Check **View all** under each section. Returning from an Order preserves its list context, while **View all** deliberately clears prior Order filters. Start a new Order and confirm **Resume draft** after restarting the Android app. See the [verification record](./implementation-status.md#adm-11--dashboard-metrics-and-navigation).

**Acceptance:** every displayed number/caption is derivable from a documented query and every visible action works.

## ADM-12 — Finish required profile, settings, and Tenant-closure UX

**Priority:** P0 Admin milestone

**Dependencies:** `FND-02`–`FND-05`, `FND-08`

**Status:** Independent review, 817 tests across 78 suites and the Android emulator walkthrough passed. Client, Server and Shared passed [CI at `894f952`](https://github.com/Kargnin/sales-app/actions/runs/49982703296).

- [x] Replace the More placeholder with only supported destinations.
- [x] Build profile editing, linked provider and session management and useful tenant settings.
- [x] Add a typed one-row-per-Tenant Settings model/API and Admin form for `visitSessionTimeoutMinutes`, defaulting to 30 and enforcing whole-minute values from 5 through 30 server-side.
- [x] Link only to configured support/legal/about destinations; otherwise remove their menu entries rather than creating placeholder subsystems.
- [x] Keep actor/Tenant-aware audit events in the relevant entity timelines and server projections; do not build a separate generic audit-viewer screen in v1.
- [x] Add clear destructive-action confirmations and session/cache consequences.
- [x] Add one guarded Tenant-closure action with clear 30-day grace/finality copy and a limited cancel-closure path; do not add record-by-record deletion, a privacy centre, custom retention controls, or legal-hold editing to ordinary Admin settings.
- [x] Verify Client, Server and Shared CI before merge.

**Demo.** In a disposable emulator business, sign in twice as the same Admin. Open **Profile & settings** from the side menu. Save and clear a phone number, then **Sign out other sessions**. Check that the current session keeps its draft and the other session loses access. Set **Visit session timeout** to 5 minutes and verify that only new Visits use the change.

Choose **Close business** and confirm. Sign back in as the original Admin. Only recovery and sign-out should be available. Before the 30-day deadline, choose **Cancel closure** and **Reopen business**. Confirm that old sessions remain revoked and the draft is gone. See the [verification record](./implementation-status.md#adm-12--profile-settings-and-business-closure).

**Acceptance:** no production menu item opens a generic placeholder; profile/session changes are consistent across client and server; closure is reversible only during its 30-day grace and ordinary settings cannot bypass retention policy.

## ADM-13 — Admin responsive, accessibility, and performance pass

**Priority:** P0 release gate

**Dependencies:** `FND-08`, `ADM-00`–`ADM-12`

**Status:** Independent review and 834 automated tests passed locally. See [Android and web measurements](./admin-responsive-verification.md). Client, Server and Shared passed [CI at `bd8f389`](https://github.com/Kargnin/sales-app/actions/runs/49987145530).

- [x] Design explicit phone, tablet, and desktop layouts for Admin-dense screens.
- [x] Show INR amounts with Indian digit grouping (₹2,36,400.15) across Admin screens. Preserve exact decimal values and check large totals at increased text sizes.
- [x] Keep the Dashboard tab label readable at 360 dp with 130% text. The Android emulator previously truncated it at that size.
- [x] Check the first tests in [ShopApproval](../../../client/src/__tests__/features/shops/ShopApproval.test.tsx) and [OrderDetail](../../../client/src/__tests__/features/OrderDetail.test.tsx) under cold CI conditions. Each previously hit Jest’s five-second limit. The two cases now have a 15-second limit. Assertions, query waits and the global timeout are unchanged.
- [x] Personalize the Dashboard greeting with the signed-in Admin or business name. Check long names on narrow phones with the menu and notification buttons visible.
- [x] Use virtualized lists and render only active expensive views.
- [x] Audit keyboard focus, screen-reader labels, touch targets, contrast, reduced motion, text scaling and validation alert markup.
- [ ] Verify spoken feedback and bright-light readability on physical Android hardware.
- [x] Check Android system status icon contrast on the light Order Summary preview.
- [x] Measure the in-memory JPEG preview on the Android emulator after removing the `Response.blob()` conversion.
- [x] Show a Back button when **View shop** opens Shop details directly from a Visit on Android. During ADM-10 the first direct opening had no on-screen Back button. Android system Back and the web Back link both returned to Visit details.
- [x] Keep **Review order** visible during Android Product search. In ADM-07, the keyboard hid this action.
- [x] Keep **Continue** visible while entering a Shop phone number on Android. In the ADM-04 emulator check, pressing Back to dismiss the numeric keyboard revealed the button. After a failed Shops refresh, verify Retry also restores the pending count without another pull.
- [x] Integrate the original ADM-13 reporting under DEC-040 (historical). Check outbound analytics and crash payloads for sensitive data, prevent session replay, reset on sign-out and verify reporting outages do not delay or break the app.
- [x] Measure cold and warm navigation, prefetch behavior and private-data cleanup under slow connections and User changes.
- [x] Profile native list, map and detail transitions on the emulator and web list and detail transitions in browsers using large synthetic datasets. Keep embedded maps off web.
- [ ] Repeat navigation and JPEG memory measurements on representative physical hardware.
- [x] Verify Client, Server and Shared CI before merge.

**Demo.** With large phone text, check the five tabs and long Dashboard greeting. Open a Shop from Visit history and use the on-screen Back button. Try Shop registration and Order entry with the keyboard visible. Open an Order Summary and check the status icons. On desktop, navigate by keyboard and confirm that the side menu stays visible. See [verification and remaining checks](./implementation-status.md#adm-13--admin-layout-performance-and-diagnostics).

**Acceptance:** supported breakpoints and accessibility checks are documented and pass; large lists and native maps do not show avoidable jank or memory pressure; responsive Admin web workflows do not depend on an embedded map.

## ADM-14 — Admin milestone acceptance and release gate

**Priority:** P0 release gate

**Dependencies:** `FND-02`–`FND-08`; `ADM-00`–`ADM-13`

**Status:** Independent review and all 847 tests in 82 suites passed locally. The [Admin acceptance matrix](./admin-acceptance.md) records the Chromium journeys and remaining release checks. Client, Server and Shared passed [CI at `80b060c`](https://github.com/Kargnin/sales-app/actions/runs/49990594125).

- [x] Run the full shared, server and client suites with a fresh Firestore emulator. Require the integration and rules tests to run.
- [x] Add end-to-end paths for Google and Apple sign-in, signup and provider recovery, Shop create/edit/approve/reject/archive, Product CRUD, Order create/transition/payment/refund/pre-Refund correction, Salesman invite/deactivate, Visit review, Notifications, and logout/session expiry.
- [x] Test manual Order Status Link sharing after acknowledgement: Admin same-Tenant access, Salesman Creator-only access, denial for non-Creator and cross-Tenant callers, repeatable share/copy, environment-correct URLs, raw-token absence from generic lists, and no provider/delivery state or effect on Order validity and the cancellation clock.
- [x] Test sole-Admin protections through direct requests, `{ role: 'admin' }` overposting, concurrent member/status actions, and fresh invalid fixtures that attempt zero or multiple active Admins.
- [x] Keep embedded Admin web maps outside the v1 end-to-end acceptance matrix. Cover web Shop list/search/detail, reference-location proposal and evidence presentation, external Open in Maps, and the absence of Map toggles/pickers/placeholders; retain appropriate native map workflow coverage separately.
- [x] Test forbidden/cross-tenant, duplicate tap, network error, stale data, media failure, empty tenant, and concurrent lifecycle cases.
- [x] Test server and Firestore SDK authorization independently, including replay of a previously valid Firebase credential after Better Auth logout, expiration, deactivation or closure. Test the full transaction and concurrency suite.
- [x] Test optional signing and interrupted or declined requests independently of Order creation. Verify analytics and crash redaction and sign-out cleanup for the ADM-14 build (historical DEC-040). Keep hosted validation at REL-01.
- [x] Test `DEC-036` boundaries with controlled time: immediate access revocation, reversible deactivation versus permanent pseudonymization, one-year Visit evidence eligibility, review/dispute/legal-hold blocking, 30-day closure cancellation/finality, duplicate/partial purge retries, sealed-record exclusion, and restore-time purge replay.
- [x] Confirm there is a single Firestore data path and no prototype import, secondary database or compatibility dependency.
- [x] Remove or feature-flag every incomplete production entry point.
- [x] Update the current status and identify the dated audit snapshots as historical. Keep the active backlog for the remaining milestones.
- [x] Verify all three CI jobs, including both required Chromium journeys, before starting SAL-01.

**Demo.** Follow the [browser instructions](../../../server/README.md#admin-browser-acceptance). Review the Google Order and Refund journey, then the Apple invitation, Shop and Visit review journey. Check the [native photo retest](./admin-responsive-verification.md#visit-photo-memory) separately. Live providers, real devices and production services remain release checks.

**Acceptance:** a release candidate passes the agreed Admin acceptance matrix without relying on mock data, missing routes, local-only media, skipped database tests or hosted credentials in ordinary CI.

---

# Milestone C — build the Salesman experience after Admin acceptance

## SAL-01 — Enforce tenant-wide Shop access and Visit/Order provenance

**Priority:** P0 Salesman foundation

**Dependencies:** `FND-01`, `FND-04`, `ADM-06`, completed `ADM-14` Admin gate

**Status.** Independent engineering review and [local checks](./implementation-status.md#sal-01--salesman-access-and-provenance) passed. Client, Server and Shared passed [CI at `3bbbec3`](https://github.com/Kargnin/sales-app/actions/runs/49992431085).

- [x] Expose every approved, non-archived Shop in the Tenant as an Available Shop to every active Salesman.
- [x] Preserve the registering User as provenance only and expose that Salesman's pending/rejected registrations separately as My Submissions.
- [x] Preserve factual Order Creator independently from Shop registration, intake method, and optional Visit; never treat an Admin Creator as a Salesman.
- [x] Enforce tenant plus Shop approval/archive policy—not creator ownership—in Visit and Order data access.
- [x] Permit any active Salesman to find the same-Tenant Cancelled Order needed for an in-person Refund without treating Order Creator, Payment recorder, Shop registrant, or prior visitor as ownership; keep all cross-Tenant access denied.
- [x] Link Orders to Visits where required and define standalone Order exceptions.
- [x] Add cross-tenant, pending/rejected/archived, creator-versus-visitor, and historical-actor tests.

**Demo.** Run the [Salesman access demo](../../../server/README.md#salesman-access-demo) with disposable accounts in the local emulators. Check separate Shop lists, a colleague completing their own Visit with an Order, direct phone Orders and a Refund recorded by a third Salesman.

**Acceptance:** all active Salesmen can service the same Available Shops without gaining cross-Tenant or non-approved access; Shop Registration provenance never becomes an authorization rule; Visits and Orders retain their actual actor.

## SAL-02 — Build the guarded online Salesman shell

**Priority:** P0

**Dependencies:** `FND-03`–`FND-05`, `SAL-01`

**Status.** Independent review and 855 tests across 83 suites passed locally. Client, Server and Shared passed [CI at `f3d0220`](https://github.com/Kargnin/sales-app/actions/runs/49994006474). SAL-04 covered the first Salesman walkthrough on an Android emulator.

- [x] Route active Salesmen to [the field tabs](../../../client/app/%28salesman%29/_layout.tsx) at `/field`.
- [x] Reuse permission-aware guards and block rendering until identity resolves.
- [x] Keep shared Shop and Product presentation outside Admin route modules.
- [x] Add notification badge, loading, unauthorized, expired-session, and connectivity-required states.
- [x] Keep valid credentials on temporary network failure while preventing protected actions from claiming success without server acknowledgement.

**Demo.** Follow the [field sign-in journey](./implementation-status.md#sal-02--guarded-salesman-shell) with a local invitation. Check the first tab, **Me**, a denied Admin link and a failed notification update before signing out.

**Acceptance:** an invited Salesman logs in online and lands in a guarded shell, cannot enter Admin UI, and sees a recoverable connectivity-required state rather than being logged out during a temporary network failure.

## SAL-03 — Build Available Shops and My Submissions

**Priority:** P0 Salesman milestone

**Dependencies:** `SAL-01`, `SAL-02`, `FND-07`

**Status.** Independent review and 868 tests across 85 suites passed locally. SAL-03 passed [CI at `9e637f0`](https://github.com/Kargnin/sales-app/actions/runs/49995755618).

- [x] Show all approved, non-archived Tenant Shops in Available Shops, regardless of who registered or previously visited them.
- [x] Show Shops registered by the signed-in Salesman in a separate My Submissions view with pending/rejected correction states.
- [x] Add bounded search/filter and native-mobile map queries, virtualized lists, and active-view-only rendering.
- [x] Preserve useful call, WhatsApp, directions, and detail actions with status-aware availability.
- [x] Add loading, denied, empty, network-error, retry, and stale-response states.
- [x] Check native navigation and map controls on the emulator with SAL-04.
- [ ] Verify performance and real contact handlers on physical Android hardware.

**Demo.** Follow the [Salesman Shop checks](../../../client/README.md#salesman-shop-checks). Verify the difference between a shared approved Shop and a private submission. Interrupt a refresh, retry, then open a rejection notice. See the [verification record](./implementation-status.md#sal-03--available-shops-and-my-submissions).

**Acceptance:** connected views enforce the Tenant/approval/archive policy, never imply Shop ownership, and remain usable on representative low-end Android devices.

**Reporting change before SAL-04.** Independent review, 875 automated tests and two Android unit tests passed for [DEC-044 reporting](./implementation-status.md#umami-reporting). Client, Server and Shared passed [CI at `2869676`](https://github.com/Kargnin/sales-app/actions/runs/49997939193). REL-01 retains the live delivery and device checks.

## SAL-04 — Complete Salesman Shop registration

**Priority:** P0 Salesman milestone

**Dependencies:** `SAL-02`, `SAL-03`, `ADM-01`

**Status.** Independent review and 884 tests in 85 suites passed locally. The Android emulator walkthrough passed, including the final address correction. Client, Server and Shared passed [CI at `e4cfb4b`](https://github.com/Kargnin/sales-app/actions/runs/50001150662).

- [x] Move/adapt the existing form into the Salesman route tree without Admin navigation leakage.
- [x] Require a real reference location proposal for every new Shop, with explicit GPS permission/error/manual pin states, `High`/`Highest` current-location capture, pair/reported-accuracy validation, and provenance; never let the client assert trust or use `Balanced` or a fabricated fallback as a trusted Shop location. Include no extra profile inputs beyond the accepted minimal Shop contract.
- [x] Require server acknowledgement before showing success; retain current form values for an in-screen retry after recoverable network failure.
- [x] Show truthful pending state, approval notification, rejection reason, and correction/resubmission.

**Demo.** Follow the [Salesman registration walkthrough](../../../client/README.md#register-and-correct-a-shop). Lose the response after the server commits, try Back, choose **Stay here** and retry. Check the same Shop through rejection, correction, resubmission and approval. See the [verification record](./implementation-status.md#sal-04--salesman-shop-registration).

**Acceptance:** a connected Salesman registers a Shop exactly once, never gets fabricated coordinates or false success, and follows Admin approval through to a correctly linked result.

## SAL-05 — Build evidence-valid Visit Sessions

**Priority:** P0 Salesman core

**Dependencies:** `FND-06`, `FND-07`, `ADM-06`, `ADM-10`, `SAL-01`–`SAL-04`; Visit policy from `FND-01`

**Status.** Independent review, 960 tests across 88 suites and the Android emulator walkthrough passed. Client, Server and Shared passed [CI at `5ca31c5`](https://github.com/Kargnin/sales-app/actions/runs/50785372886). The native app supports check-in and finishing without an Order. SAL-06 adds the linked Order form.

- [x] Select any Available Shop and request two current `High`/`Highest` foreground readings at least 3 seconds apart plus camera evidence; retain both readings, reported accuracy, fix timestamps, `ageAtCaptureMs`, evidence-capture time, permission precision, mocked flag where available, calculated distances, inter-reading separation, server-received time, and policy version.
- [x] Atomically start one active Visit Session per Shop, show the current visitor to other Salesmen and support **Finish without Order**. The API also supports [completion with an Order](#sal-06--build-salesman-order-creation-and-visit-linked-ordering).
- [x] Apply the server-side Tenant timeout captured for the Session; never trust a client-provided duration or device clock for Session expiry. Separately preserve location `ageAtCaptureMs = evidenceCapturedAt - fixTimestamp`; never redefine it as server receipt/upload delay.
- [x] Surface force-close/expiry, retain evidence, and send a late acknowledged completion to Admin review without reopening the Session.
- [x] Automatically verify only after on-time completion against a trusted Shop location when both precise readings are within 50 m, report accuracy of 30 m or better, are no more than 60 seconds old at evidence capture, have centres no more than 50 m apart, and the live-camera photo is also 0–60 seconds old at evidence capture. Measure these ages before upload. Enforce the policy on the server and distinguish automatic verification from Admin acceptance.
- [x] Launch the in-app camera for Visit evidence and reject gallery/file-sourced media at both client and server boundaries.
- [x] Permit a no-photo attempt only with a captured permission/failure reason and force `review_required`; never automatically verify it.
- [x] Allow up to 30 seconds to obtain qualifying current readings. Send stale/invalid/inconsistent coordinates, approximate permission, mocked readings, an untrusted Shop location, and missing or insufficient evidence to `review_required` rather than rejecting the Visit Attempt.
- [x] Verify atomic creation of the Visit Review Hold in the API and display it in the Salesman receipt for an already linked Order. SAL-06 adds the field Order form.
- [x] Require server acknowledgement for start and completion; on interruption, refetch authoritative Session state before an idempotent retry.
- [x] Return a clear success/review summary and correct Visit-linked notification.
- [x] Confirm hosted readiness of the two collection indexes for unfinished Sessions. SAL-07 includes the metadata check.
- [ ] Repeat the GPS and camera workflow on physical Android hardware at SAL-09 and verify hosted queries at REL-01.

**Demo.** Use the [native walkthrough](../../../client/README.md#check-in-and-finish-a-visit) and the [recovery API](../../../server/README.md#salesman-visit-recovery). Check the occupied Shop with a second account, interrupt a confirmation and verify the original Session before retrying. Compare automatic verification with Admin acceptance. See the [verification record](./implementation-status.md#sal-05--salesman-visit-sessions).

**Acceptance:** every attempt retains its evidence/outcome; every accepted Visit identifies automatic verification or Admin acceptance; rejected attempts remain auditable; no two active Sessions exist for one Shop; retries cannot duplicate transitions.

## SAL-06 — Build Salesman Order creation and Visit-linked ordering

**Priority:** P0 Salesman core

**Dependencies:** `ADM-05`–`ADM-08`, `SAL-05`

**Status.** Independent review, 982 tests across 91 suites, three additional local probes and the Android emulator walkthrough passed. Client, Server and Shared passed [CI at `8ed2e88`](https://github.com/Kargnin/sales-app/actions/runs/50851499912). The Creator can share status links in the local demo setup. Live signing and the public page remain outside this check.

- [x] Provide a searchable online catalog, positive requested-quantity controls, review, authoritative server commercial totals with no tax input/projection, and the accepted field-payment behavior without stock availability claims.
- [x] Support a Visit-linked in-person Order and an authorized direct phone Order; retain the Visit link when present without making every Order depend on a Visit.
- [x] Let the server record the signed-in Salesman as factual Creator and require in-person/phone intake method; never accept creator identity from the client.
- [x] Let direct phone Orders and accepted-Visit Orders follow the no-approval path; apply an independent Visit Review Hold only when the linked Visit requires review, without delaying the Retailer Cancellation Window.
- [x] Display fulfilment and Hold state separately in Salesman Order receipt/history; do not offer Salesmen fulfilment mutations in the initial release.
- [x] Keep the pre-submit review editable but never show submitted-content edit, partial-cancellation, or Salesman cancellation controls; after acknowledgement, direct correction through Admin.
- [x] When linked to a Visit, create the Order and complete the Visit as one transactional/idempotent workflow command, or use an equally explicit server-owned transition.
- [x] Let a Salesman record a Payment from Order detail using the same outstanding-balance default and maximum, Paid in Full action, editable smaller partial amount, and immediate three-state status as Admin; never present it as awaiting Admin reconciliation.
- [x] Let a Salesman record an actual Refund on any same-Tenant Cancelled Order from the same Order detail, default and cap it at the current refundable balance, allow a smaller positive amount or Refund in Full, and count it immediately without Admin approval or reconciliation; do not grant cancellation or Payment Correction authority.
- [x] Reuse ADM-07 mobile draft recovery and online revalidation. Never persist Visit evidence in an Order draft or replay submission on reconnect.
- [x] Handle price conflicts, duplicate retries, and partial failure without false success.
- [x] Show the server acknowledgement/receipt and enable repeatable copy/share of its server-provided Order Status `shareUrl` only afterward and only when the signed-in Salesman is the immutable Order Creator. Do not infer sharing rights from Refund access, claim delivery, or change Order validity or cancellation timing when the link is shared or never shared.
- [x] Let the Salesman Creator optionally request a Documenso signature from Order detail and share the separate link manually. Reuse the Admin signing behavior and authorization. A declined or failed request must leave the acknowledged Order intact.
- [ ] Verify on physical Android hardware at SAL-09, enable production status sharing with the verified Retailer page at RET-02 and test live signing at REL-01.

**Demo.** Run [Salesman Order entry](../../../client/README.md#salesman-order-entry) and [Salesman Order recovery](../../../server/README.md#salesman-order-recovery). Compare a phone Order with one submitted during a Visit. Change a price, review the new total, interrupt the acknowledgement and check the current receipt. Use two Salesmen to verify Refund permissions. See the [verification record](./implementation-status.md#sal-06--salesman-orders-and-receipts).

**Acceptance:** a connected Salesman can place a valid direct phone Order or complete a Visit-linked Order without duplicate Orders or false success, regardless of the legacy Product stock field. The Creator can manually share the acknowledged Order; another Salesman cannot, and no sharing result is represented as provider delivery proof.

## SAL-07 — Build Salesman Visit and Order history

**Priority:** P0 Salesman milestone

**Dependencies:** `SAL-05`, `SAL-06`

**Status.** Independent review, 997 tests across 91 suites, three additional browser probes and the Android emulator walkthrough passed. Client, Server and Shared passed [CI at `7fa1fc2`](https://github.com/Kargnin/sales-app/actions/runs/50855973686).

- [x] Add paginated lists/detail, Paid, Partially Paid, Unpaid, and Pending Collection filters, separate verification/hold/fulfilment/payment timelines, and Shop links. Pending Collection selects only Unpaid or Partially Paid Orders with a positive collectible balance, and Partially Paid uses a text label plus yellow indicator without creating another destination.
- [x] Show immutable submitted contents and any whole-Order cancellation outcome without presenting a replacement Order as a revision of the original.
- [x] Show corrected effective collected totals, refunded and still-refundable amounts, Refund history, and Refund Status on same-Tenant Cancelled Orders, without exposing Admin-only Payment Correction records/reasons or conflating repayment with Payment Correction or Order cancellation.
- [x] Show corrected fulfilment truth without hiding that Admin corrected an earlier record; keep internal reasons permission-safe.
- [x] Show active, expired, force-closed, review-required, accepted, and rejected Visit outcomes accurately.
- [x] Add correction/retry navigation and notification deep links.
- [x] Show when a rejected Visit left its Order held, released, or cancelled without implying that the Visit outcome changed.

**Demo.** In **Orders**, compare **Pending collection** and **Refund due**. Check that only the Refund filters include a colleague’s eligible Orders. Under **Visits** → **History**, filter by date and verification, open a rejected Visit, then choose **View order**. Return to the same page. Open a linked notice and check that an archived Shop keeps its submitted name without a live link. See [API checks](../../../server/README.md#salesman-visit-and-order-history) and [results](./implementation-status.md#sal-07--salesman-visit-and-order-history).

**Acceptance:** the Salesman can trace every server-acknowledged Visit/Order outcome and understand any required follow-up.

## SAL-08 — Complete notifications, dashboard, profile, and settings

**Priority:** P0 Salesman milestone

**Dependencies:** `ADM-02`, `SAL-02`, `SAL-07`

**Status.** Independent review, 1,010 tests across 91 suites, the Android emulator walkthrough and [CI at `f47c5ea`](https://github.com/Kargnin/sales-app/actions/runs/50863237728) passed. SAL-09 physical Android acceptance remains open.

- [x] Build Salesman database inbox/unread state and typed deep links. Push delivery remains deferred.
- [x] Add role-meaningful dashboard metrics and actionable cards.
- [x] Add profile, linked provider and session settings and remove unsupported help/support destinations instead of shipping placeholders.
- [x] Make session and network-error behavior safe and recoverable without promising offline operation.

**Demo.** From **Shops**, open **My order value** after viewing team Refunds and verify the personal Order list resets. Follow **Accepted visits** to history and the pending Shop shortcut to **My Submissions**. In the inbox, open a Shop, Visit or Order. Check the count before and after marking notices read. In **Me**, disconnect during a phone edit, reconnect, save, then revoke another session. See the [verification record](./implementation-status.md#sal-08--salesman-overview-inbox-and-account).

**Acceptance:** all Salesman top-level navigation destinations are real, permission-correct, and clearly require connectivity where they mutate or refresh data.

## SAL-09 — Salesman real-device online acceptance gate

**Priority:** P0 release gate

**Dependencies:** `SAL-01`–`SAL-08`

**Status.** Open. The phone connection and [physical walkthrough](./salesman-acceptance.md) are pending. Browser, API and Android emulator checks have separate evidence. The public Retailer page follows at RET-02.

- [ ] Test on representative low-end Android hardware in bright outdoor conditions.
- [ ] Cover precise versus approximate permission; trusted versus geocoded/manual/legacy Shop coordinates; 50 m distance, 30 m reported-accuracy, 60 s age at capture for both readings and the photo, 3 s sampling, and 50 m inter-reading boundaries; mocked/inconsistent readings; camera/media failure; duplicate taps; clock skew; slow upload; Session expiry/force-close; transient network interruption; logout; and overlapping Visit prevention.
- [ ] Verify on Android that an acknowledged Order's Creator can repeatedly share/copy its environment-correct link, another Salesman cannot, and opening or not sharing the link has no effect on validity or the cancellation clock.
- [ ] Check optional Documenso signing, creator-only access, warm list/detail performance, logout cache cleanup and that no Retailer details, Visit evidence, signing links or location data reach Umami.
- [ ] Run cross-role flow: Salesman registers Shop → Admin approves → Salesman checks in/places Order → Admin processes → Salesman receives status.
- [x] Run [local load, Tenant isolation and lifecycle concurrency checks](./salesman-acceptance.md#evidence-to-date) with synthetic records. Physical network and rendering checks remain open.

**Acceptance:** the agreed connected Salesman critical journey passes on real hardware with no cross-role/Tenant leak, duplicate business event, or false success during network failure.

---

# Milestone D — Retailer, connectors, and production hardening

The `FUT-*` entries below are deferred reference material, not executable v1 tasks. After `SAL-09`, the active sequence skips them and continues at `RET-01 → RET-02 → REL-01` as defined by the [final plan](./final-implementation-plan.md).

## FUT-01 — Reconsider offline field operation after the connected release

**Status:** Synchronization remains deferred under `DEC-010` and `DEC-042`. Scoped read caching and safe Order draft recovery are in v1.

**Dependencies:** Accepted Admin and connected Salesman releases

- [ ] Reassess which read and mutation workflows genuinely need offline behavior based on field evidence.
- [ ] If approved, design a Field Sync Module covering encrypted Tenant/User-scoped cache and drafts, operation IDs, dependency ordering, durable media queue, retry/backoff, conflict review, session refresh, and logout/account-change wipe.
- [ ] Resolve offline Visit overlap, device-time trust, multi-day replay, Shop-before-Visit/Order dependencies, price changes, and user-visible sync states before enabling offline mutations.
- [ ] Test airplane-mode launch, process death, duplicate replay, partial media upload, conflicts, credential expiry, and data isolation on real devices.

**Acceptance:** offline capability is introduced only through a separately accepted design and never by silently caching or replaying mutations ad hoc inside screens.

## FUT-02 — In-app signature drawing and bespoke storage

**Deferred.** Optional Documenso signing is part of DEC-041, ADM-06, ADM-08 and SAL-06. Custom drawing, storage and signature review would need separate product and privacy decisions.

## FUT-03 — Reconsider inventory and production management

**Status:** Deferred by `DEC-021`

**Dependencies:** Accepted Admin and connected Salesman releases, followed by separate inventory discovery

- [ ] Use the canonical [future-enhancements entry](../../future-enhancements.md#fut-03--inventory-management-discovery) to decide whether the business needs finished-goods inventory, raw materials, production capacity, procurement, or some combination.
- [ ] Define locations/warehouses, units, movements, adjustments, audit history, availability, backorders/partial fulfilment, reservation timing, cancellation/return effects, and initial-balance migration before changing Order behavior.
- [ ] Decide whether any legacy `stockQuantity` values are trustworthy; never silently promote them to an inventory ledger.

**Acceptance:** inventory enters the active backlog only through a separately accepted product model; initial-release Order capture remains free of speculative stock rules.

## FUT-07 — Reconsider submitted Order amendments

**Status:** Deferred by `DEC-025`

**Dependencies:** Accepted Admin, Salesman, and Retailer Order workflows followed by observed correction data

- [ ] Measure how often submitted Orders are cancelled and re-entered because their commercial contents were wrong, and which mistakes caused the correction.
- [ ] Use the canonical [future-enhancements entry](../../future-enhancements.md#fut-07--submitted-order-amendment-discovery) to resolve versioning, authority, editable scope, repricing, concurrency, Holds, Payments/refunds, cancellation windows, public links, notifications, evidence, and migration as one lifecycle design.
- [ ] Promote the capability only when its observed value outweighs the additional state, UI, audit, and test surface; never add a generic line-update endpoint as an incremental shortcut.

**Acceptance:** submitted-Order mutation remains absent until a separately accepted end-to-end amendment model replaces `DEC-025` for a named future milestone.

## FUT-08 — Reconsider post-Refund financial corrections

**Status:** Deferred by `DEC-029`

**Dependencies:** Accepted Payment/Refund workflow followed by observed post-Refund discrepancy cases

- [ ] Measure actual cases where a Payment or Refund is found incorrect after the first Refund and how the business resolves the money difference.
- [ ] Use the canonical [future-enhancements entry](../../future-enhancements.md#fut-08--post-refund-financial-correction-discovery) to define immutable adjustments, over/under-refunded states, authority, approvals, Retailer communication, documents/reporting, and any accounting integration as one model.
- [ ] Promote only when evidence justifies Refund reversal/correction, post-Refund Payment Correction, chargeback, clawback, cross-Order credit, or reconciliation; never add generic financial-record edits.

**Acceptance:** v1 keeps the first-Refund correction boundary until a separately accepted settlement-exception model replaces it.

## FUT-09 — Reconsider multi-Admin and Tenant ownership transfer

**Status:** Deferred by `DEC-031`

**Dependencies:** Accepted sole-Admin production recovery followed by observed need for delegated authority or handover

- [ ] Measure why another privileged User is needed and whether the case is shared administration, temporary delegation, succession, emergency recovery, or ownership transfer.
- [ ] Use the canonical [future-enhancements entry](../../future-enhancements.md#fut-09--multi-admin-and-tenant-ownership-transfer-discovery) to define roles, granular permissions, last-Admin/Owner invariants, invitation/acceptance, transfer confirmation, recovery, audit, security notifications, and migration as one model.
- [ ] Promote only after the authority model is accepted and enforceable by the server/database; never reintroduce a generic client-controlled role field as an incremental shortcut.

**Acceptance:** v1 retains exactly one protected Admin and Salesman-only Team management until a separately accepted authority and handover model replaces `DEC-031`.

## FUT-10 — Reconsider statutory invoicing and tax

**Status:** Deferred by `DEC-032`

**Dependencies:** Accepted Admin/Salesman/Retailer Order workflow followed by qualified business/accounting discovery

- [ ] Use the canonical [future-enhancements entry](../../future-enhancements.md#fut-10--statutory-invoicing-and-tax-model-discovery) to define issuing entity/registration, document timing and identity, financial-year numbering, supplier/recipient/place-of-supply snapshots, Product classifications, tax calculations/rounding, corrections/credit notes, reporting/integrations, retention, and migration as one jurisdiction-specific model.
- [ ] Validate then-current obligations with a qualified professional and official sources; do not infer compliance from one `taxRate`, an Order ID, or existing “invoice” naming.
- [ ] Promote only with executable contracts, immutable snapshots, concurrency-safe numbering/calculation, migration rules, and end-to-end compliance tests for a named release.

**Acceptance:** v1 retains only the explicitly non-statutory Order Summary and no tax inputs until a separately accepted complete model replaces `DEC-032`.

## FUT-11 — Reconsider automatic Retailer-link delivery

**Status:** Deferred by `DEC-033`

**Dependencies:** Accepted manual Order Status Link workflow followed by observed delivery needs

- [ ] Use the canonical [future-enhancements entry](../../future-enhancements.md#fut-11--automatic-retailer-link-delivery-discovery) to measure missed shares and choose any supported SMS, WhatsApp, email, or push channel, contact/consent rules, trigger events, templates, provider boundary, retries, reminders, callbacks, delivery statuses, and failure fallback as one design.
- [ ] Keep automatic outbound delivery separate from the inbound connector work in `CON-01`; do not infer sent, delivered, or read from opening a device share sheet or copying a link.
- [ ] Promote only with explicit token-safety, role, observability, rate-limit, retry/idempotency, and cancellation-clock rules plus provider-backed tests for a named release.

**Acceptance:** v1 has no automatic outbound provider, template, queue, retry, reminder, callback, or delivery/share-attempt state; those capabilities enter scope only through a separately accepted delivery model.

## FUT-12 — Reconsider interactive Admin web maps

**Status:** Deferred by `DEC-034`

**Dependencies:** Accepted responsive Admin web workflows followed by observed need for embedded spatial interaction

- [ ] Use the canonical [future-enhancements entry](../../future-enhancements.md#fut-12--interactive-admin-web-map-discovery) to measure whether Admins need viewport browsing, marker interaction, clustering, or pin placement inside the web app rather than list/search/detail and external maps.
- [ ] If promoted, choose a supported web-map provider and define API-key/domain restrictions, attribution/licensing, geocoding boundaries, accessibility, performance, marker/viewport querying, location-picker behavior, privacy, and platform-specific testing as one design.
- [ ] Preserve the accepted Shop Reference Location and Visit evidence contracts regardless of renderer; an embedded web map must remain a presentation/input adapter and must never become the source of trust or weaken server validation.

**Acceptance:** v1 ships no embedded Admin web map and advertises none; web Shop administration remains complete through its non-map workflow until observed need justifies a separately accepted implementation.

## RET-01 — Integrate the hardened public Order session boundary

**Priority:** P0 release scope

**Status:** Pending; starts after Salesman acceptance

**Dependencies:** `ADM-06`, `SAL-09`

- [ ] Consume the minimal redacted DTO and token-based summary/tracking/direct-cancel/cancellation-request behavior owned by `ADM-06` through a runtime-validated public client adapter.
- [ ] Treat the Retailer document as an Order Summary only: expose the Order reference, never an invoice number, and reject/omit every tax or statutory-document field.
- [ ] Resolve the immutable submitted Order through its stable identity and secure token; lifecycle, Payment, and Refund projections may change, but submitted contents never do.
- [ ] Expose only Refund Status, cumulative refunded amount, remaining amount due back, and latest update time; never expose recorder identity, method, notes, Payment/Correction history, audit data, or a public Refund/confirmation action.
- [ ] Expose the public-safe five-stage fulfilment projection without Hold internals; provide only the Retailer-facing action currently allowed by the cancellation policy.
- [ ] Recompute the public current-stage projection after a correction without reopening cancellation rights or exposing the internal correction reason.
- [ ] Keep the public session independent of delivery: an Order remains valid and its cancellation clock continues even if the link is never shared; receiving or opening the link does not acknowledge the Order or move, pause, or restart that clock.
- [ ] Exclude signing links, provider metadata and recipient email from the public Order Status response. No signature or authentication step may block access. Keep tokens and internal fields out of analytics, logs, errors and unnecessary persistent storage.
- [ ] Add public-boundary acceptance tests for the 24-hour and fulfilment-start boundaries, hold acknowledgement, request survival after deadline, concurrent fulfilment/cancellation, expiry, revocation, rate limiting, invalid tokens, replay, and sanitized errors without duplicating Order domain rules.

## RET-02 — Build the public Order Status and Order Summary experience

**Priority:** P0 release scope

**Status:** Pending

**Dependencies:** `RET-01`, `ADM-08`

- [ ] Build a responsive Order Summary/tracking view that distinguishes direct cancellation, a held/pending or decided Cancellation Request, and ineligible states; include expiration/error states, printable/shareable output visibly labelled “Not a tax invoice,” and no confirmation action.
- [ ] Render the immutable submitted items and totals alongside current lifecycle information; a separately submitted replacement is a different Order with a different link.
- [ ] Show Not Started, Preparing, Ready for Dispatch, Dispatched, and Delivered with clear Retailer-facing copy; do not expose internal review evidence or Admin-only reasons.
- [ ] Present corrected current tracking truth without modelling a correction as a return or exposing audit-only details.
- [ ] Show the minimal read-only Refund summary on the existing Cancelled Order page without a separate repayment page, acknowledgement, or event-specific notification workflow.
- [ ] Do not expose share-attempt, sent, delivered, or read state; manual copy/share outside the public page is not proof that the Retailer received or opened it.

## CON-01 — Keep inbound connectors deferred until core workflows are stable

**Priority:** Not scheduled for v1

**Status:** Deferred

**Dependencies:** Admin and Salesman release acceptance

- [ ] Re-evaluate the separate Phase 5 WhatsApp/Meesho ingestion specification; do not conflate inbound Order ingestion with automatic outbound Retailer-link delivery under `FUT-11` or with v1 Manual Link Share.
- [ ] If ingestion enters scope, define a connector/system actor and channel provenance without fabricating an Admin or Salesman Creator.

## REL-01 — Production operations and release readiness

**Priority:** P0 release gate

**Status:** Pending

**Dependencies:** `FND-08`, `ADM-14`, `SAL-09`, `RET-02`

- [ ] Validate production configuration, allowed origins, secret management, rate limits, incident response and least-privilege access. Verify Firestore region, indexes, rules, transaction contention, costs and credential rotation in a protected hosted environment. Do not reset hosted data.
- [ ] Provision and verify a dedicated private, encrypted, never-versioned S3-compatible bucket. Confirm region, operating cost and retention requirements before committing to a provider. Verify scoped server-only HTTPS access, blocked anonymous reads, conditional writes, permanent deletion and absence checks. Disable automatic expiry that could bypass holds. Deploy and verify the `visitPhotos.cleanupAfter` collection group index, scheduled cleanup and retry behavior. See [storage setup](../../../server/README.md#private-visit-photos).
- [ ] Address dependency audit findings and rerun checks. Rebuild and replace old app-ID installations. Verify `com.bmstudio.salesapp` and `bmstudiosales://auth/callback` in signed builds.
- [ ] Configure each environment's web and native callbacks. Verify the Google provider and web OAuth client, Apple Services ID, signing credentials and HTTPS return URL. Keep hosted direct reads denied until provider proof. Verify protected hosted Firebase grant, read and revocation behavior before release.
- [ ] Test Google and Apple sign-in through Better Auth in release builds, supported Admin web callbacks, verified provider recovery, invitations, sign-out and immediate revocation for server and Firebase SDK reads. Verify correct production links.
- [ ] Verify optional Documenso signing with controlled test data. Exercise successful, duplicate and declined requests, provider outage and erasure.
- [ ] Verify [Umami relay](../../../server/README.md#umami-reporting) delivery with a controlled outcome and error. Check redaction and session reset. Resolve numeric JavaScript positions with the exact private release map. Test Android API 30+ crash reporting on the next enabled launch of the same release. Confirm no raw dump, private link or business data leaves through reporting.
- [ ] Review with the owner how to retain evidence from expired or force-closed Sessions with no completion. DEC-009 and DEC-036 give these attempts no final resolution deadline.
- [ ] Approve the handling of free-text Visit notes at purge, assign restricted operators and a legal decision maker, and verify applicable retention categories, basis, scope and fixed end dates. Confirm provider identity cleanup and private seal access and expiry against the [erasure inventory](../../../server/retention-erasure.md).
- [ ] Approve, configure and verify [bounded backup and recovery limits](../../../server/README.md#proposed-production-recovery-limits). Deploy and verify the three single-field collection group indexes on `tenantId` for `payments`, `corrections` and `refunds`. Verify job monitoring. Drill isolated hosted restore with the current receipts, jobs and seals. Reconcile holds and revoke stale access before reopening. Verify sealed records remain excluded.
- [ ] Prepare signed Play Store and App Store builds, app identifiers, provider redirects, permissions, privacy disclosures, account closure paths and device smoke tests. Record which builds were installed and verified. Keep store submission, review, approval and availability separate from build readiness.
- [ ] Check documentation links, current plan pointer and dated validation evidence. Record independent review, CI, device results, hosted smoke checks and remaining release risks.

**Acceptance:** Release builds, providers, hosted Firestore authorization and restore pass with documented evidence. Missing signing credentials, devices or provider access remain explicit open checks. Do not report an unverified build as shipped.

## Execution pointer

Use the [final v1 implementation plan](./final-implementation-plan.md) for sequencing and [current status](./implementation-status.md) for the latest checks and next task. The [Admin gate](./admin-acceptance.md) passed. Connectors and every `FUT-*` item remain deferred.
