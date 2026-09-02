# ADR 0003: PostgreSQL on Neon as the primary datastore

## Status

Accepted (2026-09-03)

## Context

The v1 domain relies on relational and transactional invariants across Tenant-scoped data: foreign-key integrity, immutable Order history, append-only financial records, atomic lifecycle transitions, and concurrency rules such as one active Visit Session per Shop. At decision time, the server was a MySQL prototype implemented with Drizzle ORM.

## Decision

Use PostgreSQL hosted on Neon as the primary system of record and retain Drizzle ORM, as recorded in [`DEC-035`](../audit/2026-08-31/decision-log.md#dec-035--neon-hosted-postgresql-is-the-v1-primary-datastore). Firebase/Firestore is excluded as the primary domain datastore; introducing another authoritative store or dual-write path requires a separate decision.

The PostgreSQL connection used by a deployment must support the transactions required by domain workflows. The server currently uses Drizzle's `node-postgres` adapter; the deployed connection/pooling mode remains environment-specific and must be integration-tested against Neon rather than fixed by this ADR.

## Rationale

PostgreSQL provides the relational constraints, transaction semantics, locking, indexes, and concurrency controls needed to enforce business invariants at the database boundary instead of relying on client behavior or best-effort application checks. Neon supplies managed PostgreSQL hosting, while retaining Drizzle preserves the project's typed schema/query approach and keeps database-specific choices explicit.

## Consequences

- The MySQL schema, dialect configuration, `mysql2` connection and migration code, MySQL-specific types/enums, tests, and deployment configuration had to migrate to PostgreSQL; MySQL is not a second production authority.
- Migration work must include an explicit data-transfer and verification plan for any retained prototype data, plus PostgreSQL-backed integration tests for transactions and concurrency invariants.
- A convenient driver or transport that cannot provide the required transactional behavior may be used only for non-transactional reads, not for domain commands that depend on atomicity.
- Local and ordinary CI tests use disposable PostgreSQL rather than a shared Neon database. Production uses a pooled runtime connection and a distinct direct migration/admin connection; local disposable PostgreSQL may use one direct URL for both. Both deployed connection paths still require Neon validation.

## Implementation note

On 3 September 2026, the engine port was complete: runtime used `pg` with `drizzle-orm/node-postgres`; production migration commands required a direct, non-pooler URL; PostgreSQL 17 CI validated and applied the committed baseline through its compiled runner; and the Drizzle check, fresh migration, clean reapplication, 151/151 integration tests, and guarded disposable-local seed passed. Remaining work is production hardening rather than engine selection: Neon smoke/deployment and retained-data handling, accepted lifecycle/retention metadata and archive endpoints, centralized SQLSTATE mapping, transaction/concurrency coverage, deterministic local test setup/app-listener separation, and graceful shutdown.

## Alternatives considered

- **Keep MySQL:** avoids the immediate migration but does not match the accepted managed PostgreSQL direction.
- **Use Firebase/Firestore as the primary store:** simplifies some client-centric realtime patterns but makes the relational, multi-record transaction, and database-enforced invariant model a poorer fit.
