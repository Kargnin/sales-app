# ADR 0005: Clean v1 migration baseline without prototype-data import

## Status

Superseded on 17 December 2026 by [ADR 0006](./0006-firestore-and-provider-auth.md). The following records the September decision for historical context.

## Context

The PostgreSQL engine port produced a tracked prototype baseline before the accepted v1 domain and retention schema was complete. No shared or production PostgreSQL environment has been declared authoritative, and importing prototype records would require bespoke mapping for fields and states that the accepted v1 contract deliberately removes.

Rewriting an already deployed migration would be unsafe, but preserving conversion logic for non-authoritative prototype data would create a dirty migration history and delay the initial release without protecting a committed business dataset.

## Decision

Do not import MySQL or local PostgreSQL prototype datasets into v1. Keep any existing prototype database isolated and untouched unless a separately authorized cleanup removes it.

Before the first durable shared or production-like database applies migrations, rebuild the current prototype `0000` migration as one reviewed clean v1 schema baseline and validate it from empty with fresh fixtures. A database becomes durable when it is shared or expected to preserve data across resets. From that boundary onward, applied migrations are immutable and every schema change is a forward-only committed migration.

Only explicitly marked disposable local/test databases may be reset or destructively seeded, using the existing guard and acknowledgement model.

## Consequences

- `FND-02` has no prototype export/import, reconciliation, rollback, or upgrade-test deliverable.
- Legacy prototype fields and states are not migration inputs; accepted v1 contracts and invariants define the baseline.
- Existing prototype databases are neither runtime dependencies nor automatically deleted.
- The first durable deployment is a one-way migration-history freeze and must be recorded in the release runbook.
- Any later request to retain or import prototype data requires a separate scoped migration plan before that data is touched.
