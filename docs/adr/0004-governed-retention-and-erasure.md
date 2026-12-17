# ADR 0004: Governed application-controlled retention and erasure

## Status

Accepted (2026-09-03)

## Context

The product needs durable Order and financial history while a business is operating, but Visit photos, precise GPS evidence, and User identity data create avoidable privacy exposure if retained forever. Erasure is irreversible and spans Firestore documents, linked provider records, public tokens, object storage and backups, so database cascades or a generic TTL cannot safely express the policy.

## Decision

Use explicit server-owned purge eligibility and an idempotent application worker as the v1 erasure boundary. While a Tenant is active, retain Orders, Payments, Refunds, and minimal audit history. Raw Visit photos and precise GPS evidence become purge-eligible one year after final Visit review resolution unless an open review, dispute, or legal hold blocks execution. Permanent User offboarding revokes access immediately and pseudonymizes personal details while preserving opaque provenance.

Tenant closure allows a 30-day grace period before eligible data is erased. Only records with a documented legal retention basis and end condition may be sealed beyond closure; sealed data is unavailable to normal product workflows and becomes purge-eligible when that obligation ends. Backups expire on a documented bounded schedule, and any restore must reapply completed purge markers before data is exposed.

## Consequences

- The schema and services need explicit resolution, hold, closure, purge-eligibility, worker-state, and minimal receipt metadata rather than direct client deletion or broad cascade behavior.
- Purge must coordinate redaction/deletion, object removal, and token/session revocation safely across retries and concurrent hold/review changes.
- Temporary deactivation remains reversible; permanent offboarding is a distinct terminal action. V1 does not add per-record self-service deletion, Tenant-configurable retention, or a privacy-centre workflow.
- Exact statutory categories and backup/PITR durations remain deployment/legal schedule entries, but must be bounded, documented, tested, and may not silently expand product access or indefinite retention.
