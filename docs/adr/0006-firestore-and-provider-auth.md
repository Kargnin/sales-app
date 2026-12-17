# ADR 0006 — Firestore and provider sign-in

Accepted 17 December 2026. Supersedes ADRs 0003 and 0005. The no-import rule and [governed retention policy](./0004-governed-retention-and-erasure.md) remain in force.

## Decision

The product owner chose Firebase for the app database and Better Auth with Google and Apple for sign-in. Use **Cloud Firestore as the only database**, including a Firestore adapter for Better Auth. Use the Firebase SDK in React Native for authorized reads. The server uses the Admin SDK for business writes.

- Better Auth owns sessions. After verifying a live session and active membership, the server may issue a custom Firebase token for reading. Bind access to that specific session, User and Tenant. Check live session expiry and revocation, membership and Tenant state on each protected read. Token claims alone cannot keep access alive after logout, deactivation or closure.
- Deny client writes. Expose only explicitly authorized read projections under Firestore Security Rules. Keep credentials, public tokens, signing links, private evidence and internal histories out of general list documents. Use the server for actions, sensitive projections and Retailer requests. Authorize server access independently for every resource.
- Use Firestore transactions for invariants across documents. Check related records belong to the Tenant. Protect unique verified identity, exactly one active Admin, one active Visit Session per Shop, immutable Order snapshots and bounded money movements. Keep external calls outside retryable transactions and deduplicate their effects.
- Use a bounded, User- and Tenant-scoped read cache. Prefetch likely next screens, invalidate affected reads on acknowledgement, and clear subscriptions and private data on logout or identity change. Never use a cache hit as permission, a successful submission or evidence of current connectivity.
- Start with fresh documents. Do not import, modify or delete prototype datasets. Keep rules, indexes and document contracts in version control. Review forward changes before applying them to durable data.

## Verification

`FND-02` establishes isolated Firestore emulator tests in local development and CI, including denied writes, scope, concurrency and shutdown. `FND-04` tests actual read policies. `FND-05` tests Better Auth, invitations and revocation across both access paths. `REL-01` verifies deployed rules, indexes, provider redirects, backup recovery and access revocation in a protected hosted environment before release.

The companion [decision log](../audit/2026-08-31/decision-log.md) records the Umami reporting decision (DEC-044), optional Documenso signing and the business rules unaffected by these infrastructure changes.
