# Admin-first implementation backlog

Audit date: 31 August 2026

This is the finalized task-level backlog. The [final v1 implementation plan](./final-implementation-plan.md) is the single authority for execution order and milestone gates; this document supplies detailed acceptance criteria. Completed decision checkboxes record accepted policy, `FND-02` is in progress, and all other unchecked active tasks are pending. Complete shared foundations only to the depth needed for a safe Admin milestone, finish and accept Admin, then build the Salesman experience on those foundations.

## Working rules

- Treat lifecycle and authorization work as server-owned. Client permission checks improve routing and presentation but never replace server checks.
- Implement each task as a demonstrable vertical slice with tests, empty/loading/error/connectivity states where relevant, and updated documentation.
- Do not call a screen complete while its primary CTA is inert, uses mock data, stores a local-only URI, or navigates to a missing route.
- Make request/response contracts executable shared schemas rather than parallel TypeScript assumptions.
- Record domain decisions before encoding them in routes or screens.
- Resolve non-major v1 details through the smallest safe workflow; place richer state, permissions, integrations, or exception handling in `docs/future-enhancements.md` unless it changes the core product or release boundary.
- Escalate only decisions that change v1 scope, actor/Tenant authority, core lifecycle or money/retention semantics, an irreversible operation, or a material external commitment. Routine edge cases are implementation work, not product questions.
- Keep the existing database integration tests and add focused regression tests for every P0/P1 correction.

## Definition of done for every task

- [ ] Acceptance criteria below are met on the supported platforms and roles.
- [ ] Server authorization and tenant/resource scoping are tested where data is read or mutated.
- [ ] Client states include loading, empty, success, validation, recoverable error, and forbidden states as applicable.
- [ ] Typecheck, affected unit/integration tests, and an appropriate end-to-end or manual acceptance path pass.
- [ ] No new migration drift, duplicated wire type, hardcoded environment URL, or persisted local device URI is introduced.
- [ ] `CONTEXT.md`, ADRs, API/feature documentation, and this backlog are updated when behavior or decisions change.
- [ ] Accessibility labels, touch targets, contrast, keyboard behavior, and responsive layouts are checked for changed UI.

---

# Milestone A — shared foundations required for Admin completion

These are Admin-enabling tasks, not a detour into the Salesman build.

## FND-01 — Resolve domain decisions and documentation conflicts

**Priority:** P0

**Dependencies:** None

**Status:** Complete through `DEC-037`, including contributor-instruction correction and tracked stale-document cleanup.

- [x] Make each User belong to exactly one Tenant and require email identity to be globally unique.
- [x] Define rejected Shop correction: rejection requires a reason, retains the same Shop, and only explicit resubmission changes rejected to pending approval.
- [x] Keep Shop archival separate from approval, prohibit normal hard deletion, retain all history, block new Visits/Orders, and let Admin restore the prior approval state without cancelling existing Orders.
- [x] Treat successful Order submission as Retailer acceptance by default; do not add a Retailer confirmation state or action, and make the secure public link a summary/tracking/cancellation surface.
- [x] Defer Retailer signature capture entirely from the initial release; do not add fields, media, skip reasons, review rules, or UI for it.
- [x] Use a 24-hour maximum Retailer Cancellation Window: direct cancellation before fulfilment starts, an Admin-reviewed Cancellation Request after start but before dispatch, and no normal Retailer cancellation at/after dispatch or expiry.
- [x] Atomically apply a Cancellation Hold when an eligible request is submitted; keep it valid beyond the 24-hour deadline, block all further fulfilment until Admin decides, then cancel on approval or resume the preserved state on rejection.
- [x] Make Order review exception-only: direct phone and accepted-Visit Orders need no Admin approval; a `review_required` linked Visit creates a Visit Review Hold, the cancellation clock still starts, and Visit acceptance releases only that hold.
- [x] On Visit rejection, atomically replace the Visit Review Hold with an Order Review Hold; never auto-cancel, and require Admin to release or cancel the independent Order with an audited reason without clearing other holds.
- [x] Use the Admin-controlled fulfilment graph `not_started → preparing → ready_for_dispatch → dispatched → delivered`; treat Preparing as fulfilment start, Dispatched as physical pickup/departure, Holds as separate pauses, and Cancelled as a separate Order outcome.
- [x] Keep normal fulfilment forward-only; correct factual recording mistakes through a separate reason-required Admin command that preserves superseded history and never reopens cancellation or silently compensates payment/notification effects.
- [x] Derive an immutable factual Creator for every manual Order, keep intake method and Visit separate, give Admin phone Orders no Salesman attribution/credit, and defer any explicit performance-credit or connector actor model.
- [x] Keep inventory and production management outside the initial release: Order quantity records demand without availability checks, reservations, decrements, restoration, or stock-based rejection; track reconsideration only in [`FUT-03`](../../future-enhancements.md#fut-03--inventory-management-discovery).
- [x] Adopt the [minimal v1 Product and Shop data contracts](./minimal-v1-data-contracts.md): Product name plus INR selling price; Shop name, normalized primary phone, optional one-line address, and mandatory reference-location proposal; immutable Product snapshots and Shop location Revisions; evidence-led enrichment only through [`FUT-06`](../../future-enhancements.md#fut-06--richer-product-and-shop-master-data).
- [x] Let Admins and Salesmen record actual Payments without Admin reconciliation; default entry to the outstanding balance, allow a smaller partial amount, derive Unpaid/Partially Paid/Paid immediately, and make Pending Collection only an Order-list filter for non-Paid Orders.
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
- [x] Use PostgreSQL hosted on Neon as the v1 primary datastore, retain Drizzle ORM, exclude Firebase/Firestore as a primary or dual-write domain authority, and require a transaction-capable PostgreSQL connection for atomic domain commands (`DEC-035`; [`ADR 0003`](../../adr/0003-postgresql-on-neon.md)).
- [x] Adopt `DEC-036` and [`ADR 0004`](../../adr/0004-governed-retention-and-erasure.md): retain active-Tenant Order/Payment/Refund/minimal audit history; make raw Visit photo/precise GPS evidence purge-eligible one year after final resolution unless held; immediately revoke and then pseudonymize permanently offboarded Users; and erase eligible Tenant data after a 30-day closure grace while sealing only explicitly legally required records.
- [x] Start v1 from one clean accepted-schema PostgreSQL baseline without importing prototype datasets; keep old databases isolated and untouched unless separately authorized for cleanup, and make migrations append-only after the first durable deployment (`DEC-037`; [`ADR 0005`](../../adr/0005-clean-v1-migration-baseline.md)).
- [x] Retain failed verification as a review-required Visit Attempt; let Admin accept/reject it, distinguish manual acceptance from automatic GPS verification, retain failures/evidence, and keep associated Orders independent.
- [x] Require live-camera photo for automatic verification, prohibit gallery/file evidence, and send missing/failed camera capture to Admin review without blocking the Visit Attempt.
- [x] Model a Visit as an explicit Start/Complete Session and permit at most one active Session per Shop, completed with an Order or “Finish without Order.”
- [x] Make Visit Session timeout an Admin-managed Tenant Setting enforced by the server with a hard maximum of 30 minutes.
- [x] Default Visit Session timeout to 30 minutes, allow whole-minute values from 5 through 30, and apply setting changes only to newly started Sessions.
- [x] Let Admin force-close with a required reason and notification; retain evidence, release the Shop, send late completion to review, and retain a valid late Order with flagged Visit linkage.
- [x] Defer offline operation from the initial release; require acknowledged connectivity for Shop registration, Visit start/completion, and Order submission.
- [x] Capture a trusted Shop coordinate with `High`/`Highest` at 30 m reported accuracy or better and take two precise current Visit readings at least 3 seconds apart. Automatically verify only when each reading is within 50 m, reports 30 m accuracy or better, is no more than 60 seconds old at evidence capture, and their centres are no more than 50 m apart. Send mocked, approximate, stale, inconsistent, missing, untrusted, or otherwise failed evidence to review.
- [x] Do not assign Shops to Salesmen: retain the registering User as provenance only and let any active Salesman service any approved, non-archived Shop in the same Tenant.
- [x] Correct the conflicting project agent instruction; inventory and remove tracked stale/superseded documents as recorded in [documentation staleness](./documentation-staleness.md). Retain only the ignored, unrecoverable Hermes record with an explicit superseded banner and the Antigravity workflow metadata.

**Acceptance:** all main product/architecture choices identified by the audit are resolved through `DEC-037`; accepted decisions and deliberately deferred capabilities live in the decision log, focused ADRs, current product documents, and `docs/future-enhancements.md`. Contributor instructions are aligned and tracked stale-document cleanup is complete.

## FND-02 — Finish the PostgreSQL persistence foundation

**Priority:** P0

**Dependencies:** completed `FND-01`; `DEC-035`–`DEC-037`, [`ADR 0003`](../../adr/0003-postgresql-on-neon.md), [`ADR 0004`](../../adr/0004-governed-retention-and-erasure.md), and [`ADR 0005`](../../adr/0005-clean-v1-migration-baseline.md)

**Status:** In progress

- [x] Remove the MySQL runtime, dialect, direct dependency, individual `DB_*` settings, and setup scripts; freeze new MySQL-specific domain work.
- [x] Exclude MySQL and local PostgreSQL prototype datasets from v1 import. Keep old databases isolated and do not delete them automatically; destructive cleanup remains a separately authorized operation.
- [x] Port the runtime and prototype schema/query path to PostgreSQL with Drizzle 0.44 and `pg`/`drizzle-orm/node-postgres`, without combining the engine port with a Drizzle major-version migration.
- [x] Establish purpose-specific connection configuration: pooled `DATABASE_URL` for deployed runtime work and a production-required direct/unpooled `MIGRATION_DATABASE_URL` for migrations/admin work, with server-side URL ownership and a local-only fallback to one direct URL.
- [x] Translate the existing prototype baseline to PostgreSQL-native UUIDs, timezone-aware timestamps, exact `numeric` money fields, named enums, foreign keys, and required indexes, including normalized global email and one-active-Admin constraints.
- [ ] Complete transaction/concurrency hardening for atomic domain commands: centralize PostgreSQL SQLSTATE-to-domain-error mapping and test rollback, locking, timeout, pool exhaustion/recovery, and lifecycle races against the actual Neon connection mode. Do not route multi-record commands through a transport that cannot provide their required transaction.
- [ ] Rebuild the pre-durability `0000` migration as the accepted clean v1 baseline. Include server-owned final-review resolution, `purgeAfter`, dispute/legal-hold, permanent-offboarding, Tenant-closing/grace, legal-seal expiry/review, worker claim/result, and minimal purge-receipt structures; retain restrictive business-history foreign keys. `FND-08` owns the runtime policy/worker behavior.
- [ ] Add the archival fields and persistence constraints needed by Shop/Product lifecycle. `ADM-01` and `ADM-05` own the named archive/restore commands and routes; normal hard-delete routes must not remain available.
- [x] Replace ignored/local migration artifacts, the ad-hoc migrator, separately installed MySQL triggers, and schema push with the generated, reviewed, tracked PostgreSQL baseline `server/drizzle/0000_postgresql_baseline.sql` plus its snapshot/journal.
- [x] Pass `drizzle-kit check`, apply the committed baseline to a fresh PostgreSQL database, and prove reapplication is a clean no-op.
- [x] Record that prototype transfer/upgrade tests are not v1 work because no prototype data is imported; fresh-baseline, fixture, invariant, and runner-idempotency tests remain mandatory.
- [x] Replace the MySQL CI service with PostgreSQL 17, validate migration metadata, and apply committed migrations through the compiled runner before server integration tests.
- [x] Port and pass the existing server database suite on PostgreSQL 17 (151/151), including the current foreign-key, uniqueness, money, and Tenant-scope coverage.
- [ ] Add the missing transaction/concurrency tests for Admin cardinality, Visit Sessions, lifecycle changes, Payments, Refunds, and cancellation.
- [ ] Add a minimal Neon smoke test for connection/TLS/migration compatibility without making ordinary CI depend on an external database.
- [ ] Separate Express app construction from `listen()` so importing the app does not open a port.
- [ ] Provide a deterministic, repository-owned way to provision/reset the PostgreSQL test database locally, separate each test database from the app listener, and keep contributor instructions aligned. CI provisioning is already deterministic.
- [ ] Decouple the local database-availability probe from fatal runtime configuration: a missing/unreachable local `DATABASE_URL` must produce one actionable skip/recovery result while still running non-database suites; CI and explicitly required database runs must fail rather than skip.
- [x] Guard the destructive seed so it runs only with explicit acknowledgement against a local database whose name is marked disposable; validate it successfully on a disposable PostgreSQL database.
- [ ] Add server-process graceful shutdown that stops accepting work and closes the PostgreSQL pool on termination signals; cover repeated/partial shutdown safely.

> **Implementation note — 3 September 2026:** The engine port and tracked prototype baseline are implemented. Runtime uses `pg` plus `drizzle-orm/node-postgres`; CI runs PostgreSQL 17 and committed migrations; Drizzle check, fresh migration, no-op reapplication, all 151 integration tests, and the guarded disposable-local seed passed. `DEC-037` closes retained-data handling. This task remains in progress for the clean accepted-v1 baseline, lifecycle/retention primitives, Neon validation, SQLSTATE, concurrency, deterministic-local-test, app/listener, and shutdown work above.

**Acceptance:** before durable deployment, a clean PostgreSQL database reaches the accepted v1 schema through the reviewed baseline with no prototype import; after the recorded durability boundary, migrations are append-only. Transaction/concurrency tests pass locally and in CI; a Neon smoke path proves production compatibility; MySQL is no longer a runtime, CI, migration, or contributor-instruction dependency; and the server test suite imports the app without opening a listener or exiting during local availability detection.

## FND-03 — Establish authoritative transport contracts and client auth synchronization

**Priority:** P0

**Dependencies:** `FND-01`, `FND-02`

- [ ] Define shared runtime schemas for requests, query parameters, success responses, pagination, and a standard error envelope.
- [ ] Include trusted Shop location provenance/accuracy and Visit fix timestamps, `evidenceCapturedAt`, `ageAtCaptureMs`, `serverReceivedAt`, per-reading distance, inter-reading separation, permission/mock signals, photo provenance, policy version, and review reasons in the executable evidence contracts.
- [ ] Normalize JSON dates and decimal/money representation explicitly.
- [ ] Implement the accepted Product/Shop v1 contracts, immutable submitted Order Item snapshots, Shop Reference Location Revisions, Dashboard metrics, and a redacted non-statutory Order Summary DTO; remove unaccepted prototype fields, every tax/invoice field, and legacy stock/status claims from current-scope contracts.
- [ ] Define executable Payment contracts with decimal-safe amount, server-derived recording User/time, cumulative paid and outstanding totals, and the three-state Payment Status; do not introduce a Collection DTO or reconciliation state.
- [ ] Define executable Refund contracts with decimal-safe amount, server-derived recording User/time, cumulative refunded and refundable totals, the four-state Refund Status, Admin/Salesman write/read projections, and the minimal redacted public summary.
- [ ] Define the Admin-only Payment Correction contract with Payment ID, corrected effective amount, required reason, server-derived actor/time, immutable history, no-Refund eligibility, and recalculated projections; do not use paid/repaid booleans, rewrite financial records, or add post-Refund correction.
- [ ] Remove role from every member-create/invitation input in v1; derive every post-signup member as Salesman, reject unknown/overposted privilege fields, and expose the sole Administrator separately from manageable Salesmen in response projections.
- [ ] Define the Order Status Link contract: the server creates it only after acknowledged submission and returns an environment-correct `shareUrl` only from authorized Order creation/detail responses; generic lists omit the raw token, and no share-attempt, sent, delivered, read, or reminder state enters the v1 transport model.
- [ ] Parse responses at the client boundary instead of relying on caller-provided generics.
- [ ] Make terminal authentication failure atomically clear Zustand identity, secure token storage, user-scoped Query data, and sensitive drafts according to policy.
- [ ] Distinguish network/transient failures from invalid credentials; never delete valid credentials merely because `/me` is unreachable, and show a connectivity-required state instead.
- [ ] Revalidate `docs/onboarding-gotchas.md` against the implemented shared contracts, forms, navigation guards, and PostgreSQL setup; remove superseded recipes, date the result, and retain only reproducible current lessons.
- [ ] Add contract/error/auth-state regression tests.

**Acceptance:** client and server consume the same executable wire schemas; field errors survive the API boundary; a network failure does not become a logout or false success; invalid refresh clears all authenticated state once.

## FND-04 — Implement consistent authorization and role-safe route guards

**Priority:** P0

**Dependencies:** `FND-01`–`FND-03`

- [ ] Define granular permissions and resource policies for current roles, Shop lifecycle actions, Team administration, Products, Visits, Orders, Payments, Refunds, Payment Corrections, and Notifications.
- [ ] Add a granular `orders:share` permission and enforce the resource policy on the server: Admin may share any Order in their Tenant; Salesman may share only an Order whose immutable Creator is that User; access to record a Refund on another Order never grants sharing authority. Treat client-side button visibility as UX only.
- [ ] Enforce `DEC-031` at the server/database boundary: Tenant signup is the only Admin-creation path, Team commands manage Salesmen only, and no route can create/promote a second Admin or deactivate/delete/demote the sole Admin.
- [ ] Deny submitted-Order content mutation for every role and public session; cancellation, fulfilment, Hold, Payment, Refund, and Payment Correction permissions remain named policies rather than generic Order-update authority.
- [ ] Deepen or replace the shallow `tenantScope` middleware with an access context and tenant/resource-aware data interface.
- [ ] Add cross-tenant, inactive-user, creator-provenance, lifecycle-status, and role regression tests for every protected route family.
- [ ] Add an Admin route-group guard that blocks rendering and queries until authentication/permissions resolve.
- [ ] Add explicit loading and unauthorized states and remove Salesman-to-Admin menu mappings.
- [ ] Prepare the same headless guard for the future Salesman route group.

**Acceptance:** unauthorized content cannot mount or query during hydration; server tests prove role plus tenant/resource enforcement; navigation is derived from permissions, not scattered role string checks.

## FND-05 — Harden sessions, invitations, password reset, and identity

**Priority:** P0

**Dependencies:** `FND-01`, `FND-02`, `FND-03`

- [ ] Enforce the chosen email identity rule at the database and query layer.
- [ ] Require the sole Admin to establish and verify a globally unique recovery email; do not treat an unverified address as a usable recovery channel.
- [ ] Encode exactly one protected active Admin per Tenant in the clean v1 schema and signup/member commands. Prototype anomalies are not imported; fresh invalid fixtures must fail rather than being silently repaired.
- [ ] Check token version during refresh; add rotating/revocable refresh sessions and reuse detection.
- [ ] Add server logout/revoke and a full password-reset request/consume lifecycle with hashed expiring tokens, atomic single use, and session revocation after success; treat successful sole-Admin recovery as a production requirement rather than relying on another Admin.
- [ ] Make reset requests enumeration-safe and rate-limited; deliver links through an environment-aware Adapter and complete the unauthenticated reset UI.
- [ ] Replace stateless reusable invites with persisted, hashed, expiring, atomically consumed invitation records.
- [ ] Support revoke/resend and environment-configured universal/deep links.
- [ ] Apply shared request validation and tenant plan/member limits.
- [ ] Add tests for consumed, expired, revoked, replayed, wrong-tenant, inactive-user, password-change, reset enumeration/rate limits, and refresh-reuse cases.

**Acceptance:** the same invitation cannot register twice; old refresh credentials cannot mint sessions after revocation/version changes; the sole Admin can complete recovery through the verified channel without changing Tenant identity or Admin cardinality; loss of that channel has no privilege-creating bypass; direct, overposted, and concurrent attempts to create zero/multiple active Admins fail closed; and no UI emits localhost links outside local development.

## FND-06 — Build durable Visit-evidence media infrastructure

**Priority:** P0 for verified Visits

**Dependencies:** `FND-02`–`FND-04`

- [ ] Use one deletion-capable object store behind a thin storage adapter plus a local/test fake. Enforce `DEC-036`: raw Visit photos become purge-eligible one year after final review resolution, an open review/dispute/legal hold blocks deletion, and worker retries can prove object removal without retaining the evidence itself. Provider selection is an implementation choice unless it creates a material cost, residency, or contractual commitment.
- [ ] Add signed upload or server upload flow with MIME/type, byte-size, dimension, and authorization validation.
- [ ] Keep local draft URI distinct from uploaded durable URL.
- [ ] Provide compression/progress/retry/cancel/cleanup behavior and a test adapter.
- [ ] Integrate with live-camera Visit evidence. Product and Shop profile media are excluded from v1 and may reuse this infrastructure only if later promoted through `FUT-06`.

**Acceptance:** a different device/session can display saved media; failed or abandoned uploads are recoverable and cleaned up; unauthorized tenant access is rejected.

## FND-07 — Standardize bounded collection queries and idempotent commands

**Priority:** P0 v1 foundation

**Dependencies:** `FND-02`–`FND-04`

- [ ] Validate and cap page/limit, define stable sort/cursor behavior, and return pagination metadata.
- [ ] Add server-side search/status/date filters needed by Admin Shops, Products, Orders, Visits, Team, and Notifications.
- [ ] Add idempotency keys to create/payment/refund/lifecycle commands that can be retried or double-tapped.
- [ ] Add duplicate-request and boundary tests.

**Acceptance:** no primary list requires loading a whole tenant dataset; repeating an acknowledged mutation with the same key does not duplicate business effects.

## FND-08 — Implement governed retention, offboarding, and Tenant closure

**Priority:** P0 before production

**Dependencies:** `FND-02`, `FND-04`–`FND-06`; `DEC-036` and [`ADR 0004`](../../adr/0004-governed-retention-and-erasure.md)

- [ ] Consume the lifecycle/retention columns, constraints, and claim primitives owned by `FND-02`; this task owns eligibility rules, commands, worker behavior, retries, receipts, and cross-resource effects rather than a second schema design.
- [ ] Build one server-owned Retention and Erasure Module; clients may request only authorized permanent offboarding or Tenant closure and may never nominate arbitrary records, purge dates, legal holds, or storage keys.
- [ ] Retain Orders, Payments, Refunds, and minimal explanatory audit history throughout an active Tenant; keep Notifications as removable operational projections rather than audit authority.
- [ ] Derive raw Visit photo/precise-GPS `purgeAfter` from final automatic/Admin review resolution plus one year. Recheck open review, dispute, and explicit legal hold at execution and retain only the accepted non-reconstructive evidence summary after purge.
- [ ] Keep reversible Salesman deactivation separate from terminal permanent offboarding. On either state, deny access and revoke sessions immediately; on permanent offboarding, also revoke invitations/credentials and pseudonymize personal identity while preserving opaque provenance. Never offer permanent offboarding for the sole Admin of an active Tenant.
- [ ] Implement Tenant closure as one guarded Admin command with a restricted 30-day grace/cancel path, followed by final access/token revocation, User pseudonymization, and coordinated erasure. Seal only records carrying an explicit applicable legal category/basis and retention end/review date, outside normal product/API access.
- [ ] Run a bounded, concurrency-safe, idempotent worker that claims eligible work, rechecks holds, coordinates PostgreSQL redaction/deletion, public-token revocation and object deletion, retries partial failures, and records a minimal receipt without deleted personal/evidence data.
- [ ] Define a bounded backup/PITR age-out schedule in the production runbook. Keep completed purge/tombstone records long enough to reapply them before any restored backup can serve data.
- [ ] Add clock-controlled tests for the one-year and 30-day boundaries, review/hold/purge races, duplicate worker runs, partial object-store failure, cross-Tenant/role bypass, temporary reactivation versus terminal offboarding, closure cancellation, legal-seal expiry, and restore replay.

**Acceptance:** normal routes and cascades cannot bypass policy; access loss is immediate; irreversible work waits for the correct boundary; retrying purge is harmless; raw evidence disappears from every live store when eligible; sealed records are inaccessible and expire deliberately; and backup restoration cannot resurrect purged data into product access.

---

# Milestone B — complete the Admin experience

## ADM-00 — Establish the Order transition kernel needed by Shop safety

**Priority:** P0; first Admin domain task

**Dependencies:** completed `FND-01`–`FND-08`

- [ ] Create the first narrow Interface of the Order Lifecycle Module around allowed transitions and cancellation of open Orders when a Shop is rejected.
- [ ] Move the existing Shop-rejection Order mutation behind that Interface and make it transactional, tenant-safe, idempotent, and concurrency-tested.
- [ ] Return a typed result that the Shop Lifecycle Module can use without knowing Order storage details.
- [ ] Keep the Module extensible internally for placement, payment, and public behavior in `ADM-06`; do not create a second temporary service or speculative inventory seam.

**Acceptance:** Shop code no longer queries or mutates Orders directly; rejected-Shop Order effects have one tested transition path that `ADM-06` deepens rather than replaces.

## ADM-01 — Secure and centralize the Shop lifecycle

**Priority:** P0

**Dependencies:** `FND-01`–`FND-04`, `ADM-00`

- [ ] Create a Shop Lifecycle Module for create, approve, reject, edit details, archive, and restore, with named endpoints/commands consuming the archival persistence owned by `FND-02`.
- [ ] Remove `status` from generic update input and enforce allowed transition source states.
- [ ] Require and retain a rejection reason; allow authorized correction of rejected Shop details and explicit `rejected → pending_approval` resubmission on the same Shop.
- [ ] Apply the accepted rejection effects to open Orders through the Order Lifecycle interface.
- [ ] Replace hard delete with archive/soft-delete and preserve Visits, Orders, Payments, and audit history; only the governed `FND-08` path may later redact or erase data under `DEC-036`.
- [ ] Store archival separately from approval; exclude Archived Shops from new Visit/Order selection, keep existing Orders independent, and restore the prior approval state.
- [ ] Write typed domain/outbox events in the same PostgreSQL transaction as the Shop change, then deliver Notification projections through an idempotent bounded dispatcher.
- [ ] Add lifecycle, concurrency, tenant, history-retention, and bypass regression tests.

**Acceptance:** there is exactly one server path for each Shop transition; generic edit cannot change lifecycle state; archiving never erases historical transactions or cancels existing Orders; restore makes the Shop available under its prior approval state.

## ADM-02 — Build the Admin notification inbox foundation

**Priority:** P0 Admin milestone

**Dependencies:** `FND-03`, `FND-04`, `FND-07`; event shape coordinated with `ADM-01`

- [ ] Add paginated notification list, unread count/badge, mark-one/read-all, empty/error states, and refresh behavior.
- [ ] Add typed related-entity/deep-link metadata and route resolution.
- [ ] Exclude inactive recipients and deduplicate domain-event delivery.
- [ ] Treat Notification rows as operational projections rather than audit history; support bounded cleanup and Tenant-closure erasure without deleting the source audit event.
- [ ] Make the dashboard/header bell open the inbox.
- [ ] Defer push delivery behind the same delivery interface if needed, but keep the database inbox durable.

**Acceptance:** an Admin sees the pending-Shop notification in a real inbox, the bell/unread state remains consistent across refreshes/devices, and the typed destination is ready for `ADM-03` to connect to the review screen.

## ADM-03 — Implement the Shop approval queue and review workflow

**Priority:** P0 for Admin milestone

**Dependencies:** `ADM-00`–`ADM-02`

- [ ] Add pending count/filter and a dedicated approval queue.
- [ ] Build detail review with every accepted v1 Shop field plus trusted-location evidence, creator, and lifecycle history; do not show deferred profile media.
- [ ] Add approve and reject confirmation, required reason per decision, conflict handling, and result feedback.
- [ ] Show rejection reason and history, and support the later Salesman correction/resubmission deep link without creating a duplicate Shop.
- [ ] Replace the Shop list's incorrect “Review Approval” Order action with the real review route; leave genuine New Order entry-point repair to `ADM-07`.
- [ ] Ensure the Salesman receives a correctly linked approval/rejection notification for the later client.

**Acceptance:** Admin can review, approve, or reject a pending Shop end to end; double/concurrent action is handled; the Shop and related Orders/notifications reflect one coherent result.

## ADM-04 — Finish Shop create, edit, detail, list, native map, and archive UX

**Priority:** P0 Admin milestone

**Dependencies:** `FND-03`, `FND-07`, `ADM-01`

- [ ] Implement the accepted [minimal v1 Shop contract](./minimal-v1-data-contracts.md#shop-v1): name, normalized primary phone, nullable one-line address, and mandatory complete reference-location proposal; remove or hide every unaccepted prototype field.
- [ ] Persist the optional one-line address without flattening or inventing city/state/PIN fields; keep it distinct from location evidence.
- [ ] Require a valid coordinate proposal for every new Shop; preserve missing coordinates only for flagged legacy remediation, remove Mumbai fallbacks, and model permission denied, unavailable GPS, manual pin, and explicit retry.
- [ ] Replace Expo `Location.Accuracy.Balanced` with `High`/`Highest`; capture and retain source/reported accuracy instead of treating the requested tier as proof. See [Expo SDK 56 Location](https://docs.expo.dev/versions/v56.0.0/sdk/location/).
- [ ] Normalize primary phone to E.164 and validate the complete location union, coordinate range, reported accuracy, fix time, permission precision, mocked signal, and source. Keep manual/geocoded proposals untrusted; derive trust only after Admin confirmation of qualifying evidence at 30 m accuracy or better.
- [ ] Store location proposals as immutable Revisions, reset trust on replacement, and make historical Visits retain the exact Revision used for verification.
- [ ] Support intentional nullable field clearing.
- [ ] Remove or hide Shop profile image, owner name, additional owners/contacts, structured address, and other fields excluded by the accepted contract.
- [ ] Make all CTA/copy status-aware, including pending/approved/rejected/archived.
- [ ] Add bounded search/filter/sort and virtualized list behavior. On native, retain the embedded map and add marker clustering/viewport queries only as scale requires; render only the active list or map view.
- [ ] On web, remove or hide the Map view toggle, full-map/expand-map picker actions, and coordinate-only map placeholder. Keep non-map Shop list/search/detail, address, coordinates, reference-location source/trust/evidence, and an external Open in Maps action.
- [ ] Let web create/edit satisfy the mandatory reference-location proposal without an embedded map, using a supported current-device capture that meets the accepted evidence contract, geocoded text, or explicit manual coordinate entry. Never depend on a draggable pin or treat manual/geocoded coordinates as trusted.
- [ ] Add client workflow tests for create/edit/archive, location-source/trust/revision behavior, denied-location failures, native map behavior, and the web non-map path. Assert that web exposes neither misleading map controls nor a fake map surface.

**Acceptance:** every accepted v1 Shop field round-trips without silent mutation; all new Shops have a real reference location; trust and history invariants hold; no deferred prototype field leaks into the form/API; no CTA navigates to a missing route or contradicts Shop state. Native keeps its functional map; web completes the same non-map Shop administration and location-evidence work without advertising an embedded map.

## ADM-05 — Complete Product catalog setup

**Priority:** P0 Admin milestone

**Dependencies:** `FND-01`, `FND-03`, `FND-07`

- [ ] Implement the accepted [minimal v1 Product contract](./minimal-v1-data-contracts.md#product-v1): one sellable offering/pack with a unique active name and decimal-safe INR selling price, plus server-owned version/provenance/archive fields.
- [ ] Remove legacy `stockQuantity` from the clean baseline and remove/hide derived availability badges/sorting, editable stock controls, and “Check Availability” actions across shared schemas/types, server Product projections, client forms/cards/selectors, fixtures, and tests; never treat prototype values as inventory truth.
- [ ] Persist and return every accepted current-scope field; remove or hide prototype fields that have no accepted meaning.
- [ ] Remove or hide Product image, SKU, category, unit, description, tax, physical attributes, and other fields excluded by the accepted contract; tax may return only if the complete [`FUT-10`](../../future-enhancements.md#fut-10--statutory-invoicing-and-tax-model-discovery) model is promoted.
- [ ] Complete detail actions, validation messages, empty/error states, and named archive/restore behavior; remove the normal Product hard-delete path.
- [ ] Add bounded catalog search/filter/sort and client/server integration tests.

**Acceptance:** create/edit/detail/list/archive round-trip the accepted Product contract with decimal-safe prices; historical Order Item snapshots remain unchanged after Product edits; no deferred field or stock-availability claim appears in current interfaces; Product behavior is covered by workflow tests.

## ADM-06 — Deepen and secure the Order lifecycle backend

**Priority:** P0

**Dependencies:** `FND-01`–`FND-04`, `FND-07`, `ADM-00`, `ADM-01`, `ADM-05`

- [ ] Deepen the Order Lifecycle Module started in `ADM-00` and keep HTTP handlers thin.
- [ ] Accept Product/quantity intent and intake method; derive prices, immutable Creator, Tenant, line subtotals, and the commercial Order total on the server without accepting, calculating, storing, or returning tax fields.
- [ ] Query only the unique requested Product IDs as one bounded set and deterministically reject duplicates, missing Products, and cross-tenant Products.
- [ ] Replace mixed `salesmanId`/`orderSource` semantics with immutable Creator, controlled in-person/phone Intake Method, and optional Visit linkage in the clean baseline and contracts; add no prototype conversion path and never attribute an Admin Order to a Salesman.
- [ ] Remove the overloaded `confirmed` status from the clean baseline so Retailer acceptance, Admin review, and fulfilment are never represented by the same state or copy.
- [ ] Link Orders to Visits when present and atomically create an independent Visit Review Hold only for `review_required` Visit Attempts; direct phone and accepted-Visit Orders bypass routine Admin approval.
- [ ] Release only the Visit Review Hold when Admin accepts the Visit, preserve every other hold, and do not add a broad `autoApproveOrders` setting to the initial model.
- [ ] On Visit rejection, transactionally resolve the Visit Review Hold and create an Order Review Hold with no fulfilment gap; retain both histories.
- [ ] Implement an explicit, idempotent Admin release-for-fulfilment command with a required reason; when Admin instead chooses cancellation from Order Review Hold, delegate to the same Admin Cancellation command below. Resolve only the Order Review Hold and preserve the rejected Visit and all unrelated holds.
- [ ] Implement one direct Admin Cancellation command for any Not Started, Preparing, or Ready for Dispatch Order regardless of Retailer-window expiry; require reason, preserve every Payment/Hold/request/audit record, block Salesmen and public callers from this command, and make dispatch/cancellation mutually exclusive under optimistic concurrency.
- [ ] Replace the single overloaded Order status with separate Order outcome, fulfilment, Holds, Payment Status, and Refund Status axes in the clean baseline and fresh fixtures; do not import legacy `pending_approval`, `confirmed`, `cancelled`, `dispatched`, or `delivered` rows.
- [ ] Enforce Admin-only named fulfilment commands for Not Started → Preparing → Ready for Dispatch → Dispatched → Delivered, block advancement under any active Hold, and record actor/time history.
- [ ] Enforce submitted-Order immutability: expose no generic content/line update, reject mutation attempts for every role, keep Product snapshots definitive, and route corrections only through an authorized whole-Order cancellation followed by independent creation.
- [ ] Add an optimistic-concurrency-safe Correct Fulfilment State command requiring reason and explicit confirmation; retain the superseded event plus correction actor/time and never invoke payment/refund compensation implicitly.
- [ ] Let authorized Admins and Salesmen record Payments; derive Tenant, recording User, and server time, enforce `0 < amount ≤ current outstanding balance` against the transactionally current total, then update cumulative paid amount, outstanding balance, and Unpaid/Partially Paid/Paid status atomically with idempotency and concurrency protection.
- [ ] Block every new Payment after cancellation. Let any active same-Tenant Admin or Salesman record actual repayment on any Cancelled Order through one or more immutable Refunds without assignment, approval, reconciliation, Visit, or evidence; derive Tenant, recording User, server time and status, and atomically enforce `0 < amount ≤ current refundable balance` with decimal-safe arithmetic, idempotency, and concurrency protection.
- [ ] Implement Admin-only Correct Payment before the first Refund: derive Tenant/Admin/time, replace only the selected Payment's effective amount projection including zero, require a reason, preserve immutable original/Correction history, enforce a non-negative corrected amount and cumulative effective Payments no greater than the Order total, and atomically recalculate paid/outstanding amount, Payment Status, and—on a Cancelled Order—refundable balance and Refund Status without changing other Order axes.
- [ ] Permanently reject Payment Correction after the first Refund and reject every Refund edit, void, delete, or reversal at all times in v1; serialize Correct Payment against the first Refund so concurrent commands have one winner, and keep richer settlement exceptions in [`FUT-08`](../../future-enhancements.md#fut-08--post-refund-financial-correction-discovery).
- [ ] Encode the 24-hour maximum policy with atomic server-time/state eligibility: direct cancellation before fulfilment starts, Cancellation Request after start and before dispatch, and no Retailer cancellation at/after dispatch or expiry.
- [ ] Create the Cancellation Request and independent Cancellation Hold atomically; block every fulfilment transition while held, keep timely requests actionable after expiry, and implement reason-required idempotent Admin approval/rejection without clearing unrelated holds.
- [ ] Apply the same cancellation-independent Refund model to Retailer direct cancellation, approved Cancellation Requests, Visit-review cancellation, and direct Admin Cancellation; do not auto-refund or introduce inventory side effects.
- [ ] Add idempotency, typed domain events, a minimal public DTO, secure token lifecycle, and presumed-acceptance summary/tracking/cancellation semantics without a confirm action. Create the Order Status Link only after acknowledged submission, derive its environment-correct `shareUrl` on authorized creation/detail reads, and omit the raw token from generic Order lists and logs.
- [ ] Add state-machine, submitted-content immutability, no-partial-cancellation, double-payment, post-cancellation Payment rejection, pre-Refund Payment Correction/history/recalculation, Correction-versus-first-Refund race, post-Refund correction rejection, partial/double/over-limit Refund, Payment/Refund race, retry, cross-tenant, public Refund redaction, provenance, cancellation, hold-composition, 23:59 request/late-review, dispatch-race, Visit-rejection handoff, Order release/cancel, rejection-resume, inventory-independence, and no-tax-contract tests.

**Acceptance:** invalid transitions are impossible; concurrent or repeated Payment/Refund/Correction commands cannot overpay, accept a Refund above the then-current refundable balance, corrupt totals, or duplicate a ledger entry; the first Refund closes every correction path; cancellation immediately exposes any repayment due without rewriting collection history; Order capture remains independent of the legacy Product stock field; public responses contain only approved fields.

## ADM-07 — Build the complete Admin Order workflow

**Priority:** P0 for Admin milestone

**Dependencies:** `ADM-05`, `ADM-06`

- [ ] Replace Orders placeholder with bounded list, filters, search, fulfilment/payment/refund indicators, empty/error/loading states, and detail navigation; provide Paid, Partially Paid, Unpaid, Pending Collection, Refund Due, Partially Refunded, and Refunded filters on this same list without separate Collection or Refund screens.
- [ ] Build Shop selection, searchable product selection, quantity controls, a deliberate final review that explains post-submission immutability, server-priced totals, validation, and submission.
- [ ] Derive and display the signed-in Admin as Creator, require the actual intake method, leave Visit/Salesman empty for a direct Admin phone Order, and prevent client-selected creator attribution.
- [ ] Complete Order detail with line items, creator/intake/Visit provenance, status timeline, separate Payment and Refund timelines, allowed next actions, and event feedback.
- [ ] Never show submitted-content edit or partial-cancellation controls; when policy permits correction, guide Admin through whole-Order cancellation and a separately reviewed new submission without mutating the original.
- [ ] Add a reason-required Admin Cancel action for every pre-dispatch Order, including those outside the Retailer window or with Payments; show an explicit dispatch boundary, resulting refund follow-up, confirmation, conflict, and audit feedback.
- [ ] Show each independent hold and its reason without presenting Visit review as Retailer or general Order approval.
- [ ] Present the five-stage fulfilment timeline and only the currently permitted Admin action; label Dispatched as physical warehouse departure/pickup.
- [ ] Add a separate high-friction correction action with current/target stage, downstream-effect warning, mandatory reason, confirmation, and success/conflict feedback; do not present ordinary backward actions.
- [ ] Add the Order Review Hold queue with linked Visit rejection evidence and explicit reason-required release/cancel actions.
- [ ] Add a bounded Cancellation Request queue/detail action with prior fulfilment state, hold visibility, reason-required approve/reject actions, audit history, notification, and conflict feedback.
- [ ] Replace all `/orders/new` dead links with the real flow and preserve draft/navigation intent.
- [ ] Handle price changes and duplicate submission without losing the draft; do not show stock conflicts or availability promises.

**Acceptance:** Admin can create, find, view, and validly advance an Order end to end; every CTA is permission/state-correct; stale-price and retry cases have deliberate UX.

## ADM-08 — Add Admin Payment/Refund controls, Order Summary, and secure sharing

**Priority:** P0 Admin milestone

**Dependencies:** `ADM-06`, `ADM-07`

- [ ] Build a simple Payment control on Order detail: default and cap the amount at the current outstanding balance, provide Paid in Full, allow editing to a smaller positive amount, and show the resulting status immediately after server acknowledgement.
- [ ] Show cumulative paid amount, outstanding balance, Payment history, recording User/time, controlled Payment method, optional reference/notes, and concurrent-update errors; Partially Paid uses a text label plus yellow indicator rather than colour alone.
- [ ] Keep Pending Collection as a normal Order-list filter for Unpaid plus Partially Paid Orders; do not build a Collection entity, reconciliation action, queue, or separate screen.
- [ ] On Cancelled Orders, show collected, refunded, and refundable amounts plus Not Required/Due/Partially Refunded/Refunded; provide a partial/full Refund control defaulted and capped at the current refundable balance, allow a smaller positive amount, and show recorder/time, controlled method, optional reference/notes, and concurrent-update errors in a separate history.
- [ ] Keep Refund follow-up on the normal Order list/detail through status indicators and filters; do not build a separate Refund entity screen, approval/reconciliation action, or queue, and never hide the original Payment history.
- [ ] Before the first Refund, let Admin select a Payment, enter its corrected effective amount including zero plus a mandatory reason, and review original/effective values and immutable Correction history; hide the action permanently after the first Refund and never present a Correction as money returned.
- [ ] Generate the authenticated Admin preview/print/share controls for a stable Order Summary built from immutable item snapshots and public-safe current statuses; use the Order reference only, display “Not a tax invoice,” and include no invoice numbering or tax field. `RET-02` owns the public Retailer page.
- [ ] After acknowledged submission, let Admin repeatedly copy or share the server-provided Order Status `shareUrl` for any same-Tenant Order through the device share sheet or a web copy/share fallback. Do not claim or store sent/delivered/read proof, share-attempt audit, reminders, provider state, or retries, and do not make sharing gate Order validity or move, pause, or restart the 24-hour cancellation clock.

**Acceptance:** Admin can record and inspect partial/full Payments and Refunds directly; before the first Refund, Correct Payment preserves immutable history, recalculates every affected projection, and reports stale races; after the first Refund, no Payment/Refund correction action exists. Payment/Refund statuses and filters remain correct without a reconciliation workflow; Order Summary values match the authoritative Order, it is visibly non-statutory, and the shared link contains neither internal nor tax/invoice data. Manual sharing is available only after acknowledgement, is repeatable, records no delivery claim, and leaves Order validity and cancellation timing unchanged.

## ADM-09 — Complete Team management

**Priority:** P0 Admin milestone

**Dependencies:** `FND-04`, `FND-05`, `FND-07`, `FND-08`

- [ ] Add paginated/searchable member list, detail, status, and invitation state.
- [ ] Show the sole Administrator separately as read-only identity information; make the searchable/filterable manageable list Salesmen-only, with accurate active/inactive grouping.
- [ ] Implement Salesman invite, resend, revoke, copy/share, expired/consumed feedback, and plan-limit handling; remove Admin role selectors and Admin invite/create affordances.
- [ ] Add reversible Salesman activate/deactivate/edit controls plus a separately confirmed irreversible permanent-offboarding action. Both revoke access immediately; only permanent offboarding pseudonymizes personal details and it never applies to the sole Admin of an active Tenant.
- [ ] Replace console-only failure paths with inline/toast recovery.
- [ ] Keep direct Salesman creation and invitation as separate allowed paths, but make both enforce server-derived `salesman`, same-Tenant membership, plan limits, and safe credential setup; explicitly reject `{ role: 'admin' }` and other privilege overposting.

**Acceptance:** the sole Admin can manage the complete Salesman lifecycle safely but cannot mutate Admin cardinality; every link is environment-correct and single-use; inactive Salesmen immediately lose access; reversible deactivation retains reactivation, terminal offboarding preserves only opaque provenance, and direct/concurrent privilege/cardinality bypasses fail server-side.

## ADM-10 — Build Admin Visit history and review

**Priority:** P0 Admin milestone

**Dependencies:** `FND-03`, `FND-07`, `FND-08`, `ADM-06`

- [ ] Add paginated Visit list with date, Salesman, Shop, verification status, and filters.
- [ ] Add a tenant-safe Visit-detail API/projection and UI with distance/evidence/notes/order linkage and clear verified/unverified semantics. Native may render the evidence on an embedded map; web presents the coordinates and evidence without one and offers an external Open in Maps action.
- [ ] Add a review queue showing the trusted Shop reference/source/accuracy, both Visit readings and their consistency, each distance, reported accuracy, fix timestamp and age at capture, evidence-capture/server-receipt times, permission/mock signals, live-camera photo provenance, policy version, notes, and failure reasons; let Admin accept or reject without labelling manual acceptance as GPS-verified.
- [ ] On Visit acceptance, atomically release only its linked Orders' Visit Review Holds and surface any remaining holds.
- [ ] On Visit rejection, atomically hand each linked Order from Visit Review Hold to Order Review Hold, preserving history and notifying the relevant Admin/Salesman views.
- [ ] On automatic acceptance or final Admin approve/reject, record the final resolution time and server-derived one-year evidence `purgeAfter`; keep open review/dispute/legal holds visible to the retention policy without exposing purge controls in ordinary review UI.
- [ ] Let Admin force-close an active Session with reason/audit/notification and review late completion or Order linkage without reopening the Session.
- [ ] Correct notification entity links and add authorization tests.

**Acceptance:** Admin can trace a Visit to the right Shop, Salesman, evidence, and Order without exposing another tenant's data; final resolution starts the accepted evidence window exactly once and a hold prevents purge without changing the recorded decision.

## ADM-11 — Make the dashboard truthful and actionable

**Priority:** P0 Admin milestone

**Dependencies:** `ADM-03`, `ADM-07`, `ADM-10`

- [ ] Define each metric's time range, inclusion rules, trend comparison, and role meaning.
- [ ] Derive Salesman performance only from factual Salesman Creator/Visit rules; exclude Admin-created Orders and do not infer credit from Shop registration or mutable source labels.
- [ ] Align server response, client type, labels, and empty states; remove constants presented as live trends.
- [ ] Wire New Order, View All, pending approvals, recent Orders, and recent Visits to real screens.
- [ ] Add dashboard contract and rendering tests.

**Acceptance:** every displayed number/caption is derivable from a documented query and every visible action works.

## ADM-12 — Finish required profile, settings, and Tenant-closure UX

**Priority:** P0 Admin milestone

**Dependencies:** `FND-02`–`FND-05`, `FND-08`

- [ ] Replace the More placeholder with only supported destinations.
- [ ] Build profile edit/password/session management and useful tenant settings.
- [ ] Add a typed one-row-per-Tenant Settings model/API and Admin form for `visitSessionTimeoutMinutes`, defaulting to 30 and enforcing whole-minute values from 5 through 30 server-side.
- [ ] Link only to configured support/legal/about destinations; otherwise remove their menu entries rather than creating placeholder subsystems.
- [ ] Keep actor/Tenant-aware audit events in the relevant entity timelines and server projections; do not build a separate generic audit-viewer screen in v1.
- [ ] Add clear destructive-action confirmations and session/cache consequences.
- [ ] Add one guarded Tenant-closure action with clear 30-day grace/finality copy and a limited cancel-closure path; do not add record-by-record deletion, a privacy centre, custom retention controls, or legal-hold editing to ordinary Admin settings.

**Acceptance:** no production menu item opens a generic placeholder; profile/session changes are consistent across client and server; closure is reversible only during its 30-day grace and ordinary settings cannot bypass retention policy.

## ADM-13 — Admin responsive, accessibility, and performance pass

**Priority:** P0 release gate

**Dependencies:** `FND-08`, `ADM-00`–`ADM-12`

- [ ] Design explicit phone, tablet, and desktop layouts for Admin-dense screens.
- [ ] Use virtualized lists and render only active expensive views.
- [ ] Audit keyboard/focus, screen-reader labels, touch targets, contrast, reduced motion, text scaling, validation announcement, and bright-light readability.
- [ ] Profile native list/map/detail transitions and web list/detail transitions with large Tenant datasets on representative devices; do not load an embedded map on web.

**Acceptance:** supported breakpoints and accessibility checks are documented and pass; large lists and native maps do not show avoidable jank or memory pressure; responsive Admin web workflows do not depend on an embedded map.

## ADM-14 — Admin milestone acceptance and release gate

**Priority:** P0 release gate

**Dependencies:** `FND-02`–`FND-08`; `ADM-00`–`ADM-13`

- [ ] Run a clean migration and the full shared/server/client suite with the real test database.
- [ ] Add end-to-end paths for signup/login/Admin recovery, Shop create/edit/approve/reject/archive, Product CRUD, Order create/transition/payment/refund/pre-Refund correction, Salesman invite/deactivate, Visit review, Notifications, and logout/session expiry.
- [ ] Test manual Order Status Link sharing after acknowledgement: Admin same-Tenant access, Salesman Creator-only access, denial for non-Creator and cross-Tenant callers, repeatable share/copy, environment-correct URLs, raw-token absence from generic lists, and no provider/delivery state or effect on Order validity and the cancellation clock.
- [ ] Test sole-Admin protections through direct requests, `{ role: 'admin' }` overposting, concurrent member/status actions, and fresh invalid fixtures that attempt zero or multiple active Admins.
- [ ] Keep embedded Admin web maps outside the v1 end-to-end acceptance matrix. Cover web Shop list/search/detail, reference-location proposal and evidence presentation, external Open in Maps, and the absence of Map toggles/pickers/placeholders; retain appropriate native map workflow coverage separately.
- [ ] Test forbidden/cross-tenant, duplicate tap, network error, stale data, media failure, empty tenant, and concurrent lifecycle cases.
- [ ] Prove the clean accepted-v1 baseline from empty on disposable PostgreSQL, confirm there is no prototype import path, and run the full PostgreSQL transaction/concurrency suite; run only a protected minimal Neon compatibility smoke and keep ordinary E2E independent of external Neon availability.
- [ ] Test `DEC-036` boundaries with controlled time: immediate access revocation, reversible deactivation versus permanent pseudonymization, one-year Visit evidence eligibility, review/dispute/legal-hold blocking, 30-day closure cancellation/finality, duplicate/partial purge retries, sealed-record exclusion, and restore-time purge replay.
- [ ] Confirm no MySQL runtime, migration, CI, test-helper, seed/reset, or contributor-instruction dependency remains.
- [ ] Remove or feature-flag every incomplete production entry point.
- [ ] Update current-status docs and archive the dated audit/backlog snapshot when superseded.

**Acceptance:** a release candidate passes the agreed Admin acceptance matrix without relying on mock data, missing routes, local-only media, skipped database tests, MySQL, or an always-available external Neon service.

---

# Milestone C — build the Salesman experience after Admin acceptance

## SAL-01 — Enforce tenant-wide Shop access and Visit/Order provenance

**Priority:** P0 Salesman foundation

**Dependencies:** `FND-01`, `FND-04`, `ADM-06`, completed `ADM-14` Admin gate

- [ ] Expose every approved, non-archived Shop in the Tenant as an Available Shop to every active Salesman.
- [ ] Preserve the registering User as provenance only and expose that Salesman's pending/rejected registrations separately as My Submissions.
- [ ] Preserve factual Order Creator independently from Shop registration, intake method, and optional Visit; never treat an Admin Creator as a Salesman.
- [ ] Enforce tenant plus Shop approval/archive policy—not creator ownership—in Visit and Order data access.
- [ ] Permit any active Salesman to find the same-Tenant Cancelled Order needed for an in-person Refund without treating Order Creator, Payment recorder, Shop registrant, or prior visitor as ownership; keep all cross-Tenant access denied.
- [ ] Link Orders to Visits where required and define standalone Order exceptions.
- [ ] Add cross-tenant, pending/rejected/archived, creator-versus-visitor, and historical-actor tests.

**Acceptance:** all active Salesmen can service the same Available Shops without gaining cross-Tenant or non-approved access; Shop Registration provenance never becomes an authorization rule; Visits and Orders retain their actual actor.

## SAL-02 — Build the guarded online Salesman shell

**Priority:** P0

**Dependencies:** `FND-03`–`FND-05`, `SAL-01`

- [ ] Add `client/app/(salesman)/_layout.tsx`, role-correct tabs/drawer, and the existing redirect target.
- [ ] Reuse permission-aware headless guards; block rendering until identity resolves.
- [ ] Rehome shared Shop/Product presentation outside Admin route modules.
- [ ] Add notification badge, loading, unauthorized, expired-session, and connectivity-required states.
- [ ] Keep valid credentials on temporary network failure while preventing protected actions from claiming success without server acknowledgement.

**Acceptance:** an invited Salesman logs in online and lands in a guarded shell, cannot enter Admin UI, and sees a recoverable connectivity-required state rather than being logged out during a temporary network failure.

## SAL-03 — Build Available Shops and My Submissions

**Priority:** P0 Salesman milestone

**Dependencies:** `SAL-01`, `SAL-02`, `FND-07`

- [ ] Show all approved, non-archived Tenant Shops in Available Shops, regardless of who registered or previously visited them.
- [ ] Show Shops registered by the signed-in Salesman in a separate My Submissions view with pending/rejected correction states.
- [ ] Add bounded search/filter and native-mobile map queries, virtualized lists, and active-view-only rendering.
- [ ] Preserve useful call, WhatsApp, directions, and detail actions with status-aware availability.
- [ ] Add loading, denied, empty, network-error, retry, and stale-response states.

**Acceptance:** connected views enforce the Tenant/approval/archive policy, never imply Shop ownership, and remain usable on representative low-end Android devices.

## SAL-04 — Complete Salesman Shop registration

**Priority:** P0 Salesman milestone

**Dependencies:** `SAL-02`, `SAL-03`, `ADM-01`

- [ ] Move/adapt the existing form into the Salesman route tree without Admin navigation leakage.
- [ ] Require a real reference location proposal for every new Shop, with explicit GPS permission/error/manual pin states, `High`/`Highest` current-location capture, pair/reported-accuracy validation, and provenance; never let the client assert trust or use `Balanced` or a fabricated fallback as a trusted Shop location. Include no extra profile inputs beyond the accepted minimal Shop contract.
- [ ] Require server acknowledgement before showing success; retain current form values for an in-screen retry after recoverable network failure.
- [ ] Show truthful pending state, approval notification, rejection reason, and correction/resubmission.

**Acceptance:** a connected Salesman registers a Shop exactly once, never gets fabricated coordinates or false success, and follows Admin approval through to a correctly linked result.

## SAL-05 — Build evidence-valid Visit Sessions

**Priority:** P0 Salesman core

**Dependencies:** `FND-06`, `FND-07`, `ADM-06`, `ADM-10`, `SAL-01`–`SAL-04`; Visit policy from `FND-01`

- [ ] Select any Available Shop and request two current `High`/`Highest` foreground readings at least 3 seconds apart plus camera evidence; retain both readings, reported accuracy, fix timestamps, `ageAtCaptureMs`, evidence-capture time, permission precision, mocked flag where available, calculated distances, inter-reading separation, server-received time, and policy version.
- [ ] Atomically start one active Visit Session per Shop, show the current visitor to other Salesmen, and complete it with an Order or “Finish without Order.”
- [ ] Apply the server-side Tenant timeout captured for the Session; never trust a client-provided duration or device clock for Session expiry. Separately preserve location `ageAtCaptureMs = evidenceCapturedAt - fixTimestamp`; never redefine it as server receipt/upload delay.
- [ ] Surface force-close/expiry, retain evidence, and send a late acknowledged completion to Admin review without reopening the Session.
- [ ] Automatically verify only against a trusted Shop location when both precise readings are within 50 m, report accuracy of 30 m or better, are no more than 60 seconds old at evidence capture, have centres no more than 50 m apart, and the live-camera requirement passes; enforce the policy on the server and implement automatic/manual review outcomes.
- [ ] Launch the in-app camera for Visit evidence and reject gallery/file-sourced media at both client and server boundaries.
- [ ] Permit a no-photo attempt only with a captured permission/failure reason and force `review_required`; never automatically verify it.
- [ ] Allow up to 30 seconds to obtain qualifying current readings. Send stale/invalid/inconsistent coordinates, approximate permission, mocked readings, an untrusted Shop location, and missing or insufficient evidence to `review_required` rather than rejecting the Visit Attempt.
- [ ] When a completed Visit with an Order becomes `review_required`, create the linked Order's Visit Review Hold atomically and explain the exception state to the Salesman.
- [ ] Require server acknowledgement for start and completion; on interruption, refetch authoritative Session state before an idempotent retry.
- [ ] Return a clear success/review summary and correct Visit-linked notification.

**Acceptance:** every attempt retains its evidence/outcome; every accepted Visit identifies automatic verification or Admin acceptance; rejected attempts remain auditable; no two active Sessions exist for one Shop; retries cannot duplicate transitions.

## SAL-06 — Build Salesman Order creation and Visit-linked ordering

**Priority:** P0 Salesman core

**Dependencies:** `ADM-05`–`ADM-08`, `SAL-05`

- [ ] Provide a searchable online catalog, positive requested-quantity controls, review, authoritative server commercial totals with no tax input/projection, and the accepted field-payment behavior without stock availability claims.
- [ ] Support a Visit-linked in-person Order and an authorized direct phone Order; retain the Visit link when present without making every Order depend on a Visit.
- [ ] Let the server record the signed-in Salesman as factual Creator and require in-person/phone intake method; never accept creator identity from the client.
- [ ] Let direct phone Orders and accepted-Visit Orders follow the no-approval path; apply an independent Visit Review Hold only when the linked Visit requires review, without delaying the Retailer Cancellation Window.
- [ ] Display fulfilment and Hold state separately in Salesman Order receipt/history; do not offer Salesmen fulfilment mutations in the initial release.
- [ ] Keep the pre-submit review editable but never show submitted-content edit, partial-cancellation, or Salesman cancellation controls; after acknowledgement, direct correction through Admin.
- [ ] When linked to a Visit, create the Order and complete the Visit as one transactional/idempotent workflow command, or use an equally explicit server-owned transition.
- [ ] Let a Salesman record a Payment from Order detail using the same outstanding-balance default and maximum, Paid in Full action, editable smaller partial amount, and immediate three-state status as Admin; never present it as awaiting Admin reconciliation.
- [ ] Let a Salesman record an actual Refund on any same-Tenant Cancelled Order from the same Order detail, default and cap it at the current refundable balance, allow a smaller positive amount or Refund in Full, and count it immediately without Admin approval or reconciliation; do not grant cancellation or Payment Correction authority.
- [ ] Handle price conflicts, duplicate retries, and partial failure without false success.
- [ ] Show the server acknowledgement/receipt and enable repeatable copy/share of its server-provided Order Status `shareUrl` only afterward and only when the signed-in Salesman is the immutable Order Creator. Do not infer sharing rights from Refund access, claim delivery, or change Order validity or cancellation timing when the link is shared or never shared.

**Acceptance:** a connected Salesman can place a valid direct phone Order or complete a Visit-linked Order without duplicate Orders or false success, regardless of the legacy Product stock field. The Creator can manually share the acknowledged Order; another Salesman cannot, and no sharing result is represented as provider delivery proof.

## SAL-07 — Build Salesman Visit and Order history

**Priority:** P0 Salesman milestone

**Dependencies:** `SAL-05`, `SAL-06`

- [ ] Add paginated lists/detail, Paid, Partially Paid, Unpaid, and Pending Collection filters, separate verification/hold/fulfilment/payment timelines, and Shop links. Pending Collection selects Unpaid plus Partially Paid, and Partially Paid uses a text label plus yellow indicator without creating another destination.
- [ ] Show immutable submitted contents and any whole-Order cancellation outcome without presenting a replacement Order as a revision of the original.
- [ ] Show corrected effective collected totals, refunded and still-refundable amounts, Refund history, and Refund Status on same-Tenant Cancelled Orders, without exposing Admin-only Payment Correction records/reasons or conflating repayment with Payment Correction or Order cancellation.
- [ ] Show corrected fulfilment truth without hiding that Admin corrected an earlier record; keep internal reasons permission-safe.
- [ ] Show active, expired, force-closed, review-required, accepted, and rejected Visit outcomes accurately.
- [ ] Add correction/retry navigation and notification deep links.
- [ ] Show when a rejected Visit left its Order held, released, or cancelled without implying that the Visit outcome changed.

**Acceptance:** the Salesman can trace every server-acknowledged Visit/Order outcome and understand any required follow-up.

## SAL-08 — Complete notifications, dashboard, profile, and settings

**Priority:** P0 Salesman milestone

**Dependencies:** `ADM-02`, `SAL-02`, `SAL-07`

- [ ] Build Salesman database inbox/unread state and typed deep links. Keep push delivery deferred; v1 does not add provider registration or retry state.
- [ ] Add role-meaningful dashboard metrics and actionable cards.
- [ ] Add profile/password/session settings and remove unsupported help/support destinations instead of shipping placeholders.
- [ ] Make session and network-error behavior safe and recoverable without promising offline operation.

**Acceptance:** all Salesman top-level navigation destinations are real, permission-correct, and clearly require connectivity where they mutate or refresh data.

## SAL-09 — Salesman real-device online acceptance gate

**Priority:** P0 release gate

**Dependencies:** `SAL-01`–`SAL-08`

- [ ] Test on representative low-end Android hardware in bright outdoor conditions.
- [ ] Cover precise versus approximate permission; trusted versus geocoded/manual/legacy Shop coordinates; 50 m distance, 30 m reported-accuracy, 60 s age-at-capture, 3 s sampling, and 50 m inter-reading boundaries; mocked/inconsistent readings; camera/media failure; duplicate taps; clock skew; slow upload; Session expiry/force-close; transient network interruption; logout; and overlapping Visit prevention.
- [ ] Verify on Android that an acknowledged Order's Creator can repeatedly share/copy its environment-correct link, another Salesman cannot, and opening or not sharing the link has no effect on validity or the cancellation clock.
- [ ] Run cross-role flow: Salesman registers Shop → Admin approves → Salesman checks in/places Order → Admin processes → Salesman receives status.
- [ ] Run load, Tenant-isolation, and lifecycle concurrency tests.

**Acceptance:** the agreed connected Salesman critical journey passes on real hardware with no cross-role/Tenant leak, duplicate business event, or false success during network failure.

---

# Milestone D — Retailer, connectors, and production hardening

The `FUT-*` entries below are deferred reference material, not executable v1 tasks. After `SAL-09`, the active sequence skips them and continues at `RET-01 → RET-02 → REL-01` as defined by the [final plan](./final-implementation-plan.md).

## FUT-01 — Reconsider offline field operation after the connected release

**Status:** Deferred by `DEC-010`

**Dependencies:** Accepted Admin and connected Salesman releases

- [ ] Reassess which read and mutation workflows genuinely need offline behavior based on field evidence.
- [ ] If approved, design a Field Sync Module covering encrypted Tenant/User-scoped cache and drafts, operation IDs, dependency ordering, durable media queue, retry/backoff, conflict review, session refresh, and logout/account-change wipe.
- [ ] Resolve offline Visit overlap, device-time trust, multi-day replay, Shop-before-Visit/Order dependencies, price changes, and user-visible sync states before enabling offline mutations.
- [ ] Test airplane-mode launch, process death, duplicate replay, partial media upload, conflicts, credential expiry, and data isolation on real devices.

**Acceptance:** offline capability is introduced only through a separately accepted design and never by silently caching or replaying mutations ad hoc inside screens.

## FUT-02 — Reconsider Retailer signature acknowledgement

**Status:** Deferred by `DEC-013`

**Dependencies:** Accepted Admin, Salesman, and Retailer Order workflows

- [ ] Reassess whether signature evidence adds enough operational value after the simpler Order workflow is in use.
- [ ] If approved, show the final server-priced submitted Order before capture and bind the evidence to that immutable Order; if `FUT-07` amendments are ever promoted, define their effect before reuse.
- [ ] Define access, encryption, retention, deletion, audit, and public-response exclusions before storing handwritten signatures.
- [ ] Keep phone and unsigned Orders valid and preserve the Retailer's cancellation rights.

**Acceptance:** signature capture enters scope only through a separately accepted evidence, privacy, and immutable-Order design.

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
- [ ] Ensure public tokens/internal fields are not leaked into analytics, logs, errors, or unnecessary persistent storage.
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

- [ ] Finalize environment validation, CORS/origins, secrets, Expo/EAS IDs, signing, build profiles, observability, error reporting, database backup/restore, migration rollback policy, rate limits, and incident runbooks.
- [ ] Finalize Neon region/data-residency and PostgreSQL-major choices, least-privilege runtime versus migration/admin credentials, TLS, pooled/direct connection handling, connection/cold-start limits, credential rotation, monitoring/status response, and a tested backup/PITR restore drill.
- [ ] Publish the bounded backup/PITR age-out schedule, legal-retention schedule ownership, purge-worker monitoring/retry procedure, and restore-time purge/tombstone replay required by `DEC-036`; verify that sealed records never return to normal product access.
- [ ] Add a lightweight documentation check covering relative links, one active plan pointer, dated validation evidence, accepted ADR references, and the future-scope register.
- [ ] Add production smoke tests and release checklist.

## Execution pointer

Use the [final v1 implementation plan](./final-implementation-plan.md) for the one-at-a-time sequence. `FND-01` is complete, `FND-02` is the only in-progress task, and `FND-03` must not start until `FND-02` passes. Salesman UI starts only after `ADM-14` passes; connectors and every `FUT-*` item remain deferred.
