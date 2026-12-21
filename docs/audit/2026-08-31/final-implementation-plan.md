# Final v1 implementation plan

Updated 21 December 2026. SAL-04 passed [CI at `e4cfb4b`](https://github.com/Kargnin/sales-app/actions/runs/50001150662). The [client maintenance checks](./loading-and-error-states.md) passed [CI at `d44bf77`](https://github.com/Kargnin/sales-app/actions/runs/50006817881). [SAL-05](./implementation-status.md#sal-05--salesman-visit-sessions) passed local checks and awaits CI. [SAL-06](./admin-first-backlog.md#sal-06--build-salesman-order-creation-and-visit-linked-ordering) adds Salesman Order entry after SAL-05 acceptance.

This document is the single authoritative execution order for v1. The detailed task checklists and acceptance criteria remain in the [Admin-first implementation backlog](./admin-first-backlog.md); this plan controls sequencing, milestone gates, and what may be escalated as a product decision.

## Decision status

No main v1 product, domain, or architecture decision is open. The accepted decisions are recorded through `DEC-044` in the [decision log](./decision-log.md), with durable architecture choices in [`docs/adr/`](../../adr/).

Implementation must not stop to ask about routine validation, UI microcopy, retry behavior, HTTP status selection, library organization, scheduler cadence, batch size, ordinary failure states, or similar edge cases. Use the smallest safe v1 behavior, test it, and document it.

Escalate to the product owner only when the smallest safe option would materially change at least one of these boundaries:

1. the committed v1 scope or promotion of a deferred capability;
2. an actor's authority, Tenant isolation, or the single-Admin model;
3. Shop, Visit, Order, Payment, Refund, or retention lifecycle semantics;
4. an irreversible deletion, external commitment, legal/compliance position, or material recurring operating cost.

When a richer implementation may be useful but is not required, keep v1 simple and record the richer option in [`docs/future-enhancements.md`](../../future-enhancements.md). Do not reopen a settled decision through an implementation detail.

## Document authority

Use this order when sources appear to conflict:

1. [`PRODUCT.md`](../../../PRODUCT.md) and [`CONTEXT.md`](../../../CONTEXT.md) define current scope and domain language.
2. The [decision log](./decision-log.md) and accepted [ADRs](../../adr/) define settled behavior and architecture.
3. The [minimal v1 data contracts](./minimal-v1-data-contracts.md) define accepted Product, Shop, location, and privacy boundaries.
4. This document defines execution order and milestone gates.
5. The [Admin-first backlog](./admin-first-backlog.md) defines task-level acceptance criteria.
6. [Implementation status](./implementation-status.md), route traces, and dated audit evidence describe current code; they do not override accepted requirements.
7. Clearly labelled historical plans and walkthroughs are evidence only.

If current code conflicts with an accepted requirement, the requirement wins until it is deliberately superseded and recorded.

## Delivery rules

- Work on one numbered task at a time. The orchestrator can split work within that task across independent owners. Consult the principal engineer, product and design leads for material decisions. Assign review and testing to agents independent of the implementer before accepting each task.
- Define executable shared contracts and test server behavior before connecting the UI. For each task, record the demo path, independent findings, checks and outstanding device or provider tests. No Salesman UI before `ADM-14`. Use API fixtures for cross-role states until then.
- [ADR 0006](../../adr/0006-firestore-and-provider-auth.md) establishes Cloud Firestore as the only database. Begin with fresh documents. Never import or alter prototype data. Test rules and transactions with isolated local emulators in CI. Hosted validation is a release gate.
- Use the Firebase JavaScript SDK for authorized reads on Expo React Native and web. Scope bounded TanStack Query caching and prefetch to the signed-in User and Tenant. Require an online server acknowledgement for business commands. The server owns authorization, Tenant, actor, timestamps, state, immutable snapshots, totals, idempotency and retention.
- Under DEC-042, use stable resource IDs and revisions in FND-03 and idempotent submission IDs in FND-07. In ADM-07 and SAL-06, restore safe Order quantities in app-private storage separately from cached reads and acknowledged Orders. Recheck prices and permissions online. Do not queue or automatically replay writes.
- Keep the app focused on the connected Order journey. Documenso signing is optional after submission. Offline synchronization, inventory, tax invoicing, automatic Retailer messaging and embedded Admin web maps remain deferred.

## Authoritative execution order

| Stage                   | Ordered tasks                                                                                                                          | Exit gate                                                                                                                 |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Decisions               | `FND-01`                                                                                                                               | Complete through `DEC-044`.                                                                                               |
| Shared foundation       | `FND-02 → FND-03 → FND-04 → FND-05 → FND-06 → FND-07 → FND-08`                                                                         | Firestore, contracts, authorization, Better Auth, evidence, safe retries and retention pass independent review and tests. |
| Admin domain and UI     | `ADM-00 → ADM-01 → ADM-02 → ADM-03 → ADM-04 → ADM-05 → ADM-06 → ADM-07 → ADM-08 → ADM-09 → ADM-10 → ADM-11 → ADM-12 → ADM-13 → ADM-14` | The Admin milestone passes its full acceptance matrix.                                                                    |
| Salesman domain and UI  | `SAL-01 → SAL-02 → SAL-03 → SAL-04 → SAL-05 → SAL-06 → SAL-07 → SAL-08 → SAL-09`                                                       | The connected Salesman journey passes on representative Android hardware.                                                 |
| Retailer public surface | `RET-01 → RET-02`                                                                                                                      | The secure public Order Status/Order Summary and cancellation experience passes boundary tests.                           |
| Production release      | `REL-01`                                                                                                                               | Hosted Firebase and provider checks, restore, purge replay, signed builds and store readiness pass.                       |

`CON-01` and the [deferred capabilities](../../future-enhancements.md) are outside this sequence.

## Milestones and demonstration paths

### 1. Shared foundation

1. **FND-02** establishes the single Firestore data path, Admin SDK transactions, default-deny rules, indexes, deterministic emulator setup, CI and clean server lifecycle. Demonstrate a fresh run with denied client writes, Tenant isolation, competing operations and a clean shutdown. No hosted credentials or prototype migration. Finish this task before starting FND-03.
2. **FND-03** defines executable API, authorized read, auth-state and privacy-safe telemetry contracts. Validate money, dates, evidence, role projections and errors. Define cache invalidation and private-state cleanup.
3. **FND-04** enforces matching server authorization and Firestore read policies and guards role-specific routes before they render or query.
4. **FND-05** integrates Better Auth, Expo, Google and Apple with a Firestore adapter. Prove invite consumption, verified identity, provider recovery and live session revocation across server and Firebase reads.
5. **FND-06** keeps Visit photo metadata in Firestore and JPEGs behind a private S3-compatible API. Verify authorized access, retries, cancellation, 24-hour cleanup of abandoned uploads and the deletion checks in DEC-043.
6. **FND-07** bounds queries and the private cache, prefetches a selected Product and uses transactional receipts for an explicit retry from the same form. No offline replay.
7. **FND-08** implements evidence purge, permanent offboarding, Tenant closure, private seals and restore replay. Exercise these paths with synthetic data. REL-01 owns approval and hosted verification of the [recovery limits](../../../server/README.md#proposed-production-recovery-limits) and operational retention policy.

### 2. Admin

- **ADM-00–03** delivers the first demonstration. A real pending Shop notification opens a review. Admin approves or rejects with a reason. The registering Salesman can correct and resubmit the same Shop through the API.
- **ADM-04–05** completes the minimal Shop and Product forms, lifecycle and lists, with native maps and a complete non-map Admin web path.
- **ADM-06–08** delivers the first day-to-day workflow. Enter a phone Order, review authoritative prices, submit once, view the immutable summary, record partial or full collection and fulfil the Order. Also test cancellation, independent Holds, repayment, corrections and optional Documenso requests. ADM-08 owns authenticated summary and link controls. RET-02 owns the public page.
- **ADM-09–12** completes Team, Visit review using the existing Order Holds, accurate Dashboard metrics, profile, settings and Tenant closure. Hide unsupported entry points.
- **ADM-13–14** measures accessibility, responsiveness and performance, verifies the diagnostics in that build and runs the full Admin acceptance matrix. Pass this gate before Salesman UI begins.

### 3. Salesman

**SAL-01–09** protects access, builds the online shell and handles Available Shops, submissions, evidence-valid Visits, phone and Visit-linked Orders, money, optional signing, histories, notifications and settings. Verify a connected Salesman can register a Shop, receive approval, complete a Visit with an Order, then see Admin processing. Repeat with missing evidence and interrupted connectivity. SAL-09 requires real Android hardware.

### 4. Retailer and release

**RET-01–02** delivers the redacted public Order Summary, tracking and cancellation rules. **REL-01** verifies protected hosted Firestore, the private evidence bucket, sign-in, Documenso and opt-in Umami reporting under DEC-044, restore and purge replay, physical devices, and Android and iOS release builds. Record build, store submission, approval and availability separately. Preparing the app for stores does not authorize publication.
