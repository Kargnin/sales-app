# Final v1 implementation plan

Status: **Finalized and implementation-ready**
Finalized: 3 September 2026

This document is the single authoritative execution order for v1. The detailed task checklists and acceptance criteria remain in the [Admin-first implementation backlog](./admin-first-backlog.md); this plan controls sequencing, milestone gates, and what may be escalated as a product decision.

## Decision status

No main v1 product, domain, or architecture decision is open. The accepted decisions are recorded through `DEC-037` in the [decision log](./decision-log.md), with durable architecture choices in [`docs/adr/`](../../adr/).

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

## Clean PostgreSQL baseline policy

`DEC-037` and [`ADR 0005`](../../adr/0005-clean-v1-migration-baseline.md) close the former prototype-data question:

- MySQL and local PostgreSQL prototype datasets are non-authoritative and are not imported into v1.
- Existing prototype databases are not deleted automatically. Keep them isolated from v1; any later cleanup is an explicit, separately authorized operational action.
- Before the first durable shared or production-like PostgreSQL environment is created, rebuild the current prototype `0000` migration into one reviewed baseline that represents the accepted v1 schema. Validate it only with fresh seed data and fixtures.
- A database is **durable** once people share it or its data is expected to survive a reset. After any durable environment applies a migration, that migration is immutable; all later schema changes are forward-only, reviewed, and appended.
- Reset and seed commands may target only explicitly marked disposable local/test databases and must remain guarded.
- A future request to import prototype data is a separate migration project, not an implicit v1 requirement.

## Delivery rules

- Work on one numbered task at a time. A later task may not be started merely because part of an earlier task is inconvenient.
- Each task ends with its acceptance criteria, affected automated checks, a usable demonstration path, and current documentation.
- Shared backend foundations may use API fixtures to exercise cross-role states, but no Salesman UI work begins before `ADM-14` passes.
- Server owns Tenant, actor, permission, state transitions, timestamps, totals, retention eligibility, and idempotency. Client checks are presentation safeguards only.
- Use named commands for lifecycle and money changes; do not expose generic status mutation.
- Submitted Order contents and financial history follow the accepted immutability rules. Transactions and concurrency tests protect every multi-record invariant.
- V1 is online-only, has no inventory behavior, no Retailer signature, no statutory invoice/tax model, no automatic Retailer-link delivery, and no embedded Admin web map.

## Authoritative execution order

| Stage                   | Ordered tasks                                                                                                                          | Exit gate                                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decisions               | `FND-01`                                                                                                                               | Complete through `DEC-037`.                                                                                                                        |
| Shared foundation       | `FND-02 → FND-03 → FND-04 → FND-05 → FND-06 → FND-07 → FND-08`                                                                         | PostgreSQL, contracts, authorization, identity, evidence, bounded/idempotent commands, and governed retention are safe enough for the Admin build. |
| Admin domain and UI     | `ADM-00 → ADM-01 → ADM-02 → ADM-03 → ADM-04 → ADM-05 → ADM-06 → ADM-07 → ADM-08 → ADM-09 → ADM-10 → ADM-11 → ADM-12 → ADM-13 → ADM-14` | The Admin milestone passes its full acceptance matrix.                                                                                             |
| Salesman domain and UI  | `SAL-01 → SAL-02 → SAL-03 → SAL-04 → SAL-05 → SAL-06 → SAL-07 → SAL-08 → SAL-09`                                                       | The connected Salesman journey passes on representative Android hardware.                                                                          |
| Retailer public surface | `RET-01 → RET-02`                                                                                                                      | The secure public Order Status/Order Summary and cancellation experience passes boundary tests.                                                    |
| Production release      | `REL-01`                                                                                                                               | Operations, protected Neon validation, backup/restore, purge replay, builds, smoke tests, and the release checklist pass.                          |

`CON-01` and every `FUT-*` item are deferred and are not part of this execution order.

## Ownership boundaries that prevent duplicate work

- `FND-02` owns PostgreSQL schema, migrations, constraints, error mapping, connection lifecycle, local test provisioning, and persistence primitives. `FND-08` owns retention eligibility, commands, workers, retries, receipts, and cross-resource erasure behavior.
- `ADM-01` owns Shop approval, rejection, resubmission, archive, and restore commands/API/UI. `ADM-05` owns Product archive behavior. Foundations provide the persistence constraints but do not duplicate these domain workflows.
- `ADM-08` owns authenticated Admin preview, print, copy, and share controls for the Order Summary. `RET-02` owns the public Retailer page.
- `SAL-06` owns Order creation and detail actions, including Payment, Refund, and Creator-authorized sharing. `SAL-07` owns Visit/Order history, list projections, and status filters.
- `ADM-10` consumes the Order Hold model implemented by `ADM-06`; Visit review never invents a parallel Order state machine.

## Milestone detail

### 1. Shared foundation

1. `FND-02` — finish PostgreSQL persistence. Freeze the clean v1 baseline, add accepted lifecycle/retention primitives, separate app construction from listening, provide deterministic guarded local/test database lifecycle, add graceful shutdown, centralize SQLSTATE mapping, harden transactions/concurrency, and prove the protected Neon path.
2. `FND-03` — establish executable shared request, response, error, money, date, evidence, and authentication-state contracts.
3. `FND-04` — enforce server authorization/Tenant policy and role-safe client render gates.
4. `FND-05` — harden sessions, invitations, recovery, global email identity, and immediate access revocation.
5. `FND-06` — store live-camera Visit evidence durably with deletion-capable object ownership and a test adapter.
6. `FND-07` — bound every collection and make retryable business commands idempotent.
7. `FND-08` — implement governed evidence purge, permanent offboarding, Tenant closure, legal sealing, and restore-time purge replay.

### 2. Admin completion

1. `ADM-00`–`ADM-03` — establish the Order transition seam, centralize Shop lifecycle, and complete notification-to-Shop-review as the first Admin vertical slice.
2. `ADM-04`–`ADM-05` — finish minimal v1 Shop and Product administration, including native maps and the honest non-map web flow.
3. `ADM-06`–`ADM-08` — implement the complete Order/Hold/cancellation/fulfilment/payment/refund backend and Admin UI, plus non-statutory Order Summary controls.
4. `ADM-09`–`ADM-12` — complete Team, Visit review, Dashboard, profile, required settings, and Tenant closure. Remove unsupported menu destinations rather than shipping placeholders; v1 does not require a separate generic audit-viewer or support subsystem.
5. `ADM-13`–`ADM-14` — complete responsive/accessibility/performance work and pass the Admin acceptance gate.

### 3. Salesman completion

Build the guarded shell only after `ADM-14`, then complete Tenant-wide Available Shops, Shop submissions, evidence-valid Visit Sessions, direct and Visit-linked Orders, Payment/Refund entry, histories/filters, notifications/settings, and the real-device online acceptance gate in `SAL-01` through `SAL-09` order.

### 4. Retailer and release

After Salesman acceptance, complete the token-safe public boundary and public Order Status/Order Summary in `RET-01` and `RET-02`. Finish with `REL-01`; production configuration choices are operational inputs and may not weaken the accepted domain, security, retention, or migration policies.

## Next task

Start with `FND-02`. Its first bounded work packet is:

1. align the accepted v1 schema and clean-baseline migration policy;
2. make local/test PostgreSQL setup deterministic and guarded;
3. separate Express app construction, fatal runtime config, database availability detection, and the listener; close the pool gracefully;
4. validate the focused migration, database-lifecycle, and shutdown tests before moving to SQLSTATE/concurrency hardening and the Neon smoke.

Do not begin `FND-03` until the `FND-02` acceptance criteria in the detailed backlog pass.
