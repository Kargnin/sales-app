# Final Tenant erasure and private seals

[DEC-036](../docs/audit/2026-08-31/decision-log.md#dec-036--v1-uses-governed-retention-pseudonymization-and-delayed-tenant-erasure) and [ADR 0004](../docs/adr/0004-governed-retention-and-erasure.md) govern this process. Before live use, REL-01 must identify the legal decision maker and restricted operators, approve any applicable categories, scope and end dates, verify access restrictions and rehearse recovery. The application supplies no default legal basis.

## Admin commands

Run the [identity lifecycle tests](src/__tests__/identity-erasure.test.ts) and [Firestore rules tests](src/__tests__/firestore-rules.test.ts) in the isolated emulator suite. These workflows use the [shared request contracts](../packages/shared/src/schemas/auth.schemas.ts). Each new action requires its own UUID `submissionId`. An explicit retry sends the same input.

1. Use `PATCH /api/users/:id` with `status` set to `inactive` for temporary deactivation. Access stops immediately. The Admin can restore the same membership and the Salesman signs in again.
2. For permanent offboarding, send `POST /api/users/:id/offboard` with `submissionId` and `confirm` set to `true`. The server revokes access, removes sessions and blocks reactivation. The [worker](src/services/identity-erasure.service.ts) removes the Firebase UID, Better Auth user, Google or Apple binding, sessions, same-Tenant invitations and identity reservations. Only the opaque ID and former role remain in `formerMembers`. Order, Payment, Refund and audit references stay intact. A future signup cannot reclaim that ID.
3. To start Tenant closure, send `POST /api/tenant/closure` with `submissionId` and `confirm` set to `true`. All active team sessions end, including the requesting Admin's. Use the original Admin provider account to sign in again. During grace, `GET /api/users/me` returns HTTP 403 with `TENANT_CLOSING`, the verified `identityId` and the recovery details. Send that ID in `X-Expected-User` during recovery to reject a changed browser account. `GET /api/tenant/closure` returns only `closureId`, `closureRequestedAt` and `eraseAfter`.
4. Before `eraseAfter`, send `POST /api/tenant/closure/cancel` with a new `submissionId` and the current `closureId`. Cancellation removes the pending job. Pre-closure credentials stay revoked. At the exact deadline, cancellation is unavailable even if the worker has yet to run.

Use synthetic identities for these tests. Hosted provider and credential checks remain a release requirement.

## Final closure

During the 30-day grace period normal business access and public links are blocked. Only the verified sole Admin can cancel. The [worker](src/services/tenant-erasure.service.ts) verifies the deadline against the server request time and commits the irreversible `closed` state in a transaction. It removes the business name even if a dispute delays completion.

Each pass processes up to ten members and ten records per collection. Another pass drains full pages. The worker handles the following stores.

- Member cleanup removes provider identities, sessions, invitations and reservations. The Tenant pass removes remaining invitations, public Order links and former member references.
- Authoritative records include Orders, Payments, Corrections, Refunds, audit events, Shops, their location revisions, Products and Visits. The nested ledger uses [collection group indexes](../firestore.indexes.json) on `tenantId` and a Tenant path check. A parent deletion alone leaves these documents in Firestore.
- Operational data includes Notifications, pending Shop notices (`shopNoticeOutbox`), command receipts, revenue totals, active Visit pointers, active Product projections and name reservations. These copies have no seal path.
- Visit cleanup removes precise evidence, cancels pending annual work and retains the storage handle for each unsealed photo until the private store confirms absence. It also drains drafts and cancellation markers.
- For [optional signatures](README.md#optional-order-signing), the worker removes `orderSignatures` and atomically records each opaque provider reference under `documensoPurgeRequests/{externalId}`, with the envelope ID when known and the request time. It never invokes a provider operation that might email the recipient. The Tenant receipt covers local removal, private photo cleanup and this handoff. It cannot establish external erasure.

Restricted operators must monitor pending Documenso work and confirm permanent removal of the envelope, recipient data, copies and signing access with the provider. Use the external reference to reconcile a missing envelope ID. [Documenso documents a deletion limit for completed envelopes](https://docs.documenso.com/docs/developers/api/documents#delete-document). A hidden document or successful API response alone cannot establish erasure. Clear the work item only after verifying removal. REL-01 must confirm the procedure and retention limits before any live signing. During restore, stage the authoritative outstanding requests and preserve completed cleanup decisions.

Include any new persistent collection, media or provider integration in this inventory and its erasure tests before using it.

## Holds and explicit legal obligations

For annual evidence purge, an open review blocks execution. Final Tenant closure ends routine review without deciding its outcome. An unresolved dispute or explicit legal hold still blocks removal of that Visit and its evidence. Only a valid obligation ending in the future can move a held Visit into a private seal. An obligation already due at the time of closure cannot release a hold or dispute. Other records continue through cleanup. Escalate a blocked job to the designated operator for release or a documented obligation. Never mark the job complete manually.

Use the private server transaction boundary for a hold or release. A hold and an erasure decision must contend on the same Visit. Reject changes if the record has gone, `evidenceState` is `purging` or `evidencePurgedAt` exists.

When retention is legally required, the restricted operator records a `legalRetention` map on the **individual authoritative record** before erasure, using a server transaction. It requires a nonempty approved `category`, a nonempty applicable `basis` and a fixed `until` in UTC ISO format. Use the explicit end date for v1. There is no client command for these fields. A Visit obligation covers its linked photo, so verify that scope before applying it. An Order obligation never extends to related ledger entries. Invalid metadata requires operator review.

The worker atomically moves each covered record to `sealedRecords/{sha256(sourcePath)}` and schedules expiry. No business route or client read can address it. The sealed Visit retains the only live reference to its private object. At or after `until`, the worker removes the object, confirms absence, then removes the seal. A failed check leaves the job and reference available for retry.

## Restore and verification

Replay each completed offboarding by its opaque User ID even when the snapshot predates membership. This clears provider identities, sessions and reservations belonging to that ID. For an invited Salesman, the private receipt also carries the accepted invitation's opaque document ID. Replay revokes that exact invitation in the issuing Tenant even if the snapshot predates sign-in. No email or invitation token enters the receipt. Verify that other invitations and later owners of a reused address or username remain intact.

Keep the restore isolated. Reconcile current holds, pending work and private seals before replay. The current seals and completed receipts take precedence over older snapshot contents. A restored photo draft may reference an object now under seal. Tenant replay checks the object ID and Tenant against the current seals before removing bytes. Verify the latest seals and their expiry jobs remain paired before allowing traffic.

Run `npm run test:emulator --workspace=server` with synthetic fixtures. The [Tenant erasure tests](src/__tests__/tenant-erasure.test.ts) cover grace and finality, concurrent workers, nested ledger cleanup, isolation, storage retries, holds, seal expiry and restore replay. Verify hosted access controls and permanent object removal separately at REL-01.
