# Sales App implementation audit

Updated 17 December 2026. Start with the [execution plan](./final-implementation-plan.md) and [current status](./implementation-status.md). The [Admin gate](./admin-acceptance.md) passed [CI at `80b060c`](https://github.com/Kargnin/sales-app/actions/runs/49990594125). SAL-03 passed [CI at `9e637f0`](https://github.com/Kargnin/sales-app/actions/runs/49995755618). [Umami reporting](./implementation-status.md#umami-reporting) passed [CI at `2869676`](https://github.com/Kargnin/sales-app/actions/runs/49997939193) with live delivery disabled. See [Register and correct a Shop](../../../client/README.md#register-and-correct-a-shop) for SAL-04. The [Salesman API demo](../../../server/README.md#salesman-access-demo) covers Shop and Refund access. The [browser journeys](../../../server/README.md#admin-browser-acceptance) include invitation acceptance and recovery after a network interruption. See [Android and browser measurements](./admin-responsive-verification.md) for the Visit photo retest. The September validation results below are historical. They do not establish readiness for the current stack.

## Reports

- [Final v1 implementation plan](./final-implementation-plan.md) — the authoritative execution order, milestone gates, decision-escalation threshold, ownership boundaries, and next task.
- [Implementation status](./implementation-status.md) — what is implemented, partial, backend-only, stubbed, missing, or intentionally deferred.
- [Admin route traceability](./admin-route-traceability.md) — every Admin route mapped to its actual behavior, API/data path, status, and test coverage.
- [Product decision log](./decision-log.md) — accepted choices, rationale, consequences, and the now-closed main decision queue.
- [Accepted minimal v1 data contracts](./minimal-v1-data-contracts.md) — exact Product, Shop, and Shop Reference Location fields, lifecycle boundaries, API shapes, snapshots, and migration disposition.
- [Risks and architecture](./risks-and-architecture.md) — defects, security/data-integrity concerns, validation evidence, and high-leverage architecture work.
- [Admin-first backlog](./admin-first-backlog.md) — the dependency-ordered task list, with acceptance criteria, followed by Salesman and later work.
- [Documentation staleness](./documentation-staleness.md) — review and final disposition of all 21 pre-existing project-owned Markdown documents, including twelve stale/superseded, empty, or duplicate files removed after their useful conclusions were promoted.
- [Future enhancements](../../future-enhancements.md) — the canonical register for deliberately excluded capabilities so they do not leak back into initial-scope tasks.
- [ADR 0004](../../adr/0004-governed-retention-and-erasure.md) defines retention, offboarding and closure.
- [ADR 0006](../../adr/0006-firestore-and-provider-auth.md) defines Firestore, Better Auth, provider sign-in and authorized reads. It supersedes ADRs 0003 and 0005.

The route inventory, risks, documentation review and original evidence are dated audit snapshots. Current product decisions and the execution plan take precedence.

## Status vocabulary

| Status         | Meaning                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------- |
| Implemented    | The primary workflow works end to end and has no known blocking gap.                              |
| Partial        | Meaningful implementation exists, but important behavior, integration, or correctness is missing. |
| Backend only   | Server routes/data exist, but there is no usable client workflow.                                 |
| Stub/prototype | A route or component exists but does not complete the workflow.                                   |
| Missing        | No meaningful implementation was found.                                                           |
| Deferred       | Intentionally excluded from the current milestone.                                                |

## Evidence baseline

### Original audit validation — 31 August 2026

- Root TypeScript checks passed for `shared`, `server`, and `client`.
- The server production build passed.
- Shared tests passed: 25/25.
- Client tests passed: 86/86 across 11 suites.
- Server non-database tests passed: 27 checks across middleware, GPS, and health suites. The health test needed a non-sandboxed rerun because it opens a local listener.
- 124 server database integration tests were skipped because the local MySQL/Docker service was unavailable. This remains accurate evidence for the audited snapshot only; the 3 September implementation validation supersedes it as the current database result.

### PostgreSQL implementation validation — 3 September 2026

- Drizzle's committed-migration check passed against the tracked PostgreSQL baseline, snapshot, and journal.
- Applying the migrations to a fresh PostgreSQL database passed, and applying them again was a clean no-op.
- The PostgreSQL 17 integration suite passed 151/151.
- The guarded seed completed successfully against an explicitly disposable local PostgreSQL database.
- CI now uses PostgreSQL 17 and applies committed migrations before the server tests.
- A later plan-finalization rerun found two `FND-02` bootstrap defects: without `DATABASE_URL`, fatal config fails nine suites before availability handling; with an explicit unreachable URL, DB tests skip but importing the app starts listeners and the health check hits sandbox `EPERM`. The configured PostgreSQL result above remains valid.

This is a source-and-test audit, not a full device usability or production security certification.
