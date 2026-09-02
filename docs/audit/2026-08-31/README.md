# Sales App implementation audit

Audit date: 31 August 2026

This directory is the working baseline for completing the application. It separates code that merely exists from workflows that can be completed end to end, records defects and architectural risks, and orders the remaining work so the Admin experience is completed before the Salesman experience.

> **Implementation update — 3 September 2026:** The PostgreSQL engine port is complete. The server now uses `pg` with `drizzle-orm/node-postgres`, uses a pooled `DATABASE_URL` for deployed runtime work, and requires a direct `MIGRATION_DATABASE_URL` for production migrations; local disposable databases may use one direct URL for both. CI runs PostgreSQL 17, validates the tracked migration history, and applies `server/drizzle/0000_postgresql_baseline.sql` through the compiled runner. Drizzle validation, a fresh migration, idempotent reapplication, all 151 PostgreSQL integration tests, and the guarded seed on a disposable local database passed. The original 31 August validation evidence below remains a historical snapshot. `FND-02` stays open for the Neon smoke/deployment and retained-data decision, accepted lifecycle/retention metadata and archive endpoints, centralized SQLSTATE mapping, transaction/concurrency hardening, deterministic test-database/app-listener separation, and graceful shutdown.

## Executive outcome

The backend is materially ahead of the client. Authentication, tenant-aware CRUD, shops, products, orders, visits, notifications, and dashboard endpoints all have meaningful server implementations. On the client, Admin Shops and Products are the most developed areas, but neither is finished end to end. Admin Orders is still a prototype, several Admin areas are placeholders, and the Salesman route tree does not exist.

The app is therefore **not ready for an Admin-complete milestone yet**, and a Salesman cannot currently use it after login. The highest-risk gaps are authorization and session handling, unsafe Shop and Order lifecycle transitions, non-durable image handling, the absence of the `DEC-036` retention/erasure path, and the production-hardening work still open after the PostgreSQL engine port. Offline field operation and inventory management are explicitly deferred from the initial release.

## Reports

- [Implementation status](./implementation-status.md) — what is implemented, partial, backend-only, stubbed, missing, or intentionally deferred.
- [Admin route traceability](./admin-route-traceability.md) — every Admin route mapped to its actual behavior, API/data path, status, and test coverage.
- [Product decision log](./decision-log.md) — accepted choices, rationale, consequences, and the now-closed main decision queue.
- [Accepted minimal v1 data contracts](./minimal-v1-data-contracts.md) — exact Product, Shop, and Shop Reference Location fields, lifecycle boundaries, API shapes, snapshots, and migration disposition.
- [Risks and architecture](./risks-and-architecture.md) — defects, security/data-integrity concerns, validation evidence, and high-leverage architecture work.
- [Admin-first backlog](./admin-first-backlog.md) — the dependency-ordered task list, with acceptance criteria, followed by Salesman and later work.
- [Documentation staleness](./documentation-staleness.md) — review of all 21 pre-existing project-owned Markdown documents, including the later user-requested removal of stale `daily_handover.md`.
- [Future enhancements](../../future-enhancements.md) — the canonical register for deliberately excluded capabilities so they do not leak back into initial-scope tasks.
- [ADR 0003: PostgreSQL on Neon](../../adr/0003-postgresql-on-neon.md) — the accepted v1 datastore, transaction boundary, and completed engine-port direction.
- [ADR 0004: Governed retention and erasure](../../adr/0004-governed-retention-and-erasure.md) — the irreversible purge boundary, evidence window, offboarding, and Tenant-closure model.

## Recommended starting point

The `FND-01` decision gate is complete through `DEC-036`. Start implementation with shared foundations `FND-02` through `FND-08`, then `ADM-00` and `ADM-01`:

1. Finish `FND-02` on top of the completed PostgreSQL engine port: decide retained prototype-data handling, add the accepted lifecycle/retention metadata and archive endpoints, harden transaction/concurrency and SQLSTATE behavior, separate app construction from listening, make local test-database startup deterministic, add graceful shutdown, and validate the deployed Neon path.
2. Establish authoritative wire contracts and correct client authentication state handling.
3. Add render-gating route guards and a consistent server authorization policy.
4. Harden sessions, invitations, password reset, identity, and immediate access revocation.
5. Establish durable live-camera Visit-evidence storage with deletion support without making Product or Shop profile media an implicit requirement.
6. Standardize bounded collection queries and idempotent commands.
7. Implement the governed retention/offboarding/Tenant-closure worker and backup-restore purge replay.
8. Establish the Order transition kernel needed by safe Shop rejection.
9. Centralize and secure the Shop lifecycle before adding the Admin approval interface.

The active `.agents/AGENTS.md` platform conflict and historical-plan cleanup remain visible in the staleness report and should be corrected before feature coding, but they no longer represent an unresolved product decision or block `FND-02`. This order prevents the Admin UI from being completed on top of contracts and lifecycle behavior that would immediately need to be replaced for the Salesman workflow.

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

This is a source-and-test audit, not a full device usability or production security certification.
