# Minimal v1 Product and Shop data contracts

**Status:** Accepted — 1 September 2026

**Contract version:** v1

**Decision basis:** DEC-002–005, DEC-010–011, DEC-020–023, DEC-025, FUT-03, FUT-06, and FUT-07
**Scope:** The minimum connected-release data needed to maintain a Product catalog, register and approve Shops, contact a Shop, price Orders, and evaluate Visit evidence.

This contract resolves the schema choice in DEC-023. It is the accepted product/API contract, not a commitment to preserve the current physical tables. Existing fields are retained only where this contract requires them.

## Contract principles

1. Product inputs are only a name and selling price.
2. Shop inputs are only a name, primary phone, optional one-line address, and a mandatory Shop Reference Location proposal.
3. Tenant, identity, provenance, lifecycle, timestamps, trust, and audit history are server-owned.
4. Every new Shop Registration includes exactly one reference-location proposal. There is no default or fallback coordinate.
5. A Shop Reference Location and the two fresh readings submitted for a Visit Attempt are different records with different purposes.
6. Catalog and Shop edits never rewrite historical Order or Visit evidence.
7. Richer business metadata waits for observed user needs under FUT-06; inventory remains separate under FUT-03.

## Product v1

One Product represents one sellable offering or pack. Its name must therefore be sufficient for Users to distinguish it in the v1 catalog without a separate SKU, unit, variant, image, or category.

### User-writable fields

| Field          | Create   | Update               | Contract                                                                                                                            |
| -------------- | -------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `name`         | Required | Optional replacement | Trimmed text, 1–120 characters; control-only content is rejected.                                                                   |
| `sellingPrice` | Required | Optional replacement | Positive base-10 decimal string with at most two fractional digits, from `0.01` through `9999999999.99`. JSON numbers are rejected. |

The API canonicalizes `sellingPrice` to two fractional digits and stores the value exactly as a canonical decimal string or integer paise in Firestore. Application code must not parse, add, compare, or persist money using binary floating point. The initial release uses INR; currency is not chosen per Product. Supporting another operating currency requires an explicit Tenant-level currency decision rather than adding currency to individual Products.

### Server-owned fields

| Field                            | Contract                                                                   |
| -------------------------------- | -------------------------------------------------------------------------- |
| `id`, `tenantId`                 | Opaque Product identity and authenticated Tenant scope.                    |
| `version`                        | Monotonic integer used for optimistic concurrency.                         |
| `createdByUserId`, `createdAt`   | Immutable factual creator and server receipt time.                         |
| `updatedByUserId`, `updatedAt`   | Actor and server time of the latest master-data edit.                      |
| `archivedAt`, `archivedByUserId` | Null while active; set and cleared only by named archive/restore commands. |
| archive/restore events           | Immutable action, actor, and server-time history.                          |

Product names should be unique, case-insensitively after trimming, among active Products in one Tenant. Archiving frees the active name; restoring fails if another active Product now uses it.

### Order-line snapshot boundary

At Order submission, the server—not the client—loads each active Product and snapshots at least:

- `productId`;
- `productNameSnapshot`;
- `unitSellingPrice` as the canonical decimal value used to calculate the Order; and
- the Order quantity and server-calculated line subtotal.

Later Product renames, price changes, archival, or restoration never rewrite a submitted Order line or total. V1 exposes no submitted-line update or partial-cancellation contract: incorrect contents require whole-Order cancellation and a newly submitted Order.

## Shop v1

### User-writable fields

| Field               | Create             | Update                         | Contract                                                                                                                        |
| ------------------- | ------------------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `name`              | Required           | Optional replacement           | Trimmed text, 1–160 characters. Duplicate names are allowed because distinct outlets may share a trading name.                  |
| `primaryPhone`      | Required           | Optional replacement           | E.164 with `+` followed by 8–15 digits beginning with a nonzero country code. The API receives and stores the normalized value. |
| `addressLine`       | Optional or `null` | Optional replacement or `null` | One trimmed line of at most 240 characters. Empty text becomes `null`. An address is a human-readable aid only.                 |
| `referenceLocation` | Required           | Optional complete replacement  | One valid proposal from the tagged union below. Partial coordinate updates are forbidden.                                       |

### Required reference-location proposal

```ts
type ReferenceLocationProposal =
  | {
      source: 'device_current';
      latitude: number;
      longitude: number;
      requestedAccuracy: 'high' | 'highest';
      reportedHorizontalAccuracyM: number;
      fixTime: string; // ISO 8601 timestamp with offset
      permissionPrecision: 'precise' | 'approximate';
      mockedSignal: 'not_mocked' | 'mocked' | 'unknown';
    }
  | {
      source: 'manual' | 'geocoded';
      latitude: number;
      longitude: number;
    };
```

`device_current` means the app made a new foreground request at `High` or `Highest`; a last-known reading cannot be relabelled as current. `manual` means a User placed or entered the coordinate. `geocoded` means software derived the coordinate from text. Manual and geocoded coordinates are useful reference proposals but are never Trusted Shop Locations in v1.

For all variants, latitude must be finite and within `[-90, 90]`; longitude must be finite and within `[-180, 180]`. Device accuracy must be finite and greater than zero. The server rejects unknown fields, malformed timestamps, mixed variant fields, silent fallback coordinates, and any client-supplied trust, actor, Tenant, receipt-time, or confirmation value.

### Server-owned Shop fields

| Field                                       | Contract                                                                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `tenantId`, `version`                 | Opaque identity, authenticated Tenant scope, and optimistic-concurrency version.                                                      |
| `registeredByUserId`                        | Immutable Shop Registration provenance derived from authentication. Registration never means ownership or assignment.                 |
| `approvalStatus`                            | `pending_approval`, `approved`, or `rejected`; changed only by lifecycle commands.                                                    |
| approval events                             | Immutable transition history including actor and server time; rejection includes a required reason and resubmission remains explicit. |
| `currentReferenceLocationRevisionId`        | Pointer to the current immutable location revision.                                                                                   |
| `createdAt`, `updatedAt`, `updatedByUserId` | Server timestamps and latest edit actor.                                                                                              |
| `archivedAt`, `archivedByUserId`            | Archive state independent of approval state.                                                                                          |
| archive/restore events                      | Immutable action, actor, and server-time history.                                                                                     |

### Shop Reference Location revision

Each proposal creates a new immutable revision containing:

- `id`, `tenantId`, `shopId`, and a Shop-local monotonic `revisionNumber`;
- latitude, longitude, source, and the applicable device evidence from the input union;
- `proposedByUserId` from the authenticated actor and `serverReceivedAt` from the server;
- `confirmationStatus: "pending" | "confirmed"`;
- nullable `confirmedByUserId` and `confirmedAt`;
- server-derived `trustStatus: "untrusted" | "trusted"`; and
- the trust-policy version used for evaluation.

An Admin confirmation means “accepted as this Shop's current reference coordinate.” It does not itself mean GPS-trusted. On confirmation, and only for the still-current revision, the server derives `trusted` when every condition below is true:

1. source is `device_current`;
2. requested accuracy is `high` or `highest`;
3. permission precision is `precise`;
4. mocked signal is explicitly `not_mocked`; and
5. reported horizontal accuracy is no more than 30 metres.

An approximate, mocked, unknown-mock, manual, geocoded, accuracy-less, or legacy revision remains untrusted even if an Admin confirms it. Shop approval and location trust are separate: an Admin may approve a Shop with an untrusted location, but its Visit Attempts cannot pass automatic location verification.

Replacing a Shop location always appends a revision, moves the current pointer, resets confirmation to pending, and resets trust to untrusted. It never edits or deletes the prior revision. Even an Admin-proposed replacement requires a separate explicit confirmation command.

### Shop lifecycle

- A Salesman-created Shop starts `pending_approval`; an Admin-created Shop starts `approved`. Both start non-archived, and neither initial state implies location trust.
- Only an Admin approves or rejects; rejection requires a reason.
- The registering Salesman may correct the same rejected Shop and explicitly resubmit it. A new Shop must not be created as a workaround.
- Generic edit cannot change approval, confirmation, trust, or archive state.
- Archival and restoration are Admin-only named commands. Archival preserves approval state and every Registration, location, Visit, Order, rejection, and lifecycle event.
- Archived Shops cannot receive new Visits or Orders. Approved, non-archived Shops are Available Shops for every active Salesman in their Tenant.

## Reference location versus Visit evidence

A Shop Reference Location is relatively stable master evidence: one current coordinate revision proposed during registration or a later correction.

A Visit Attempt separately contains two newly requested `High`/`Highest` foreground readings from the visiting Salesman's device, taken at least three seconds apart. Those readings are never copied from, substituted by, or written back into the Shop Reference Location. The Visit records the immutable `referenceLocationRevisionId` used by verification plus the calculated distances and policy version, so a later Shop-location revision cannot change the historical result.

The full Visit rules remain those in DEC-005, DEC-006, and DEC-011; this contract only defines their Shop-side dependency.

## API boundaries

All commands are online-only, authenticated and Tenant-scoped. Reject client-supplied server fields. The client adds a UUID `submissionId` to the JSON body of every Product and Shop command. This is request metadata, separate from the user-writable fields. Retry an unchanged attempt with the same ID. Reusing a committed ID with a different actor, command, resource or validated payload within that Tenant returns HTTP 409.

### Product

- `POST /api/products` — Admin. The body contains `submissionId`, `name` and `sellingPrice`.
- `PATCH /api/products/:id` — Admin. Submit `submissionId`, `expectedVersion` and one or both user fields.
- `POST /api/products/:id/archive` and `/restore` — Admin. Submit only `submissionId` and `expectedVersion`. Each successful transition increments the version and appends an immutable lifecycle event. A name conflict on restore returns HTTP 409 and leaves the Product archived.
- `GET /api/products` — same-Tenant Admin and Salesman. Search by name prefix and sort by `name_asc` (default) or `name_desc` across the [bounded list](../../../server/README.md#bounded-list-reads). Only Admin can include archived entries with `includeArchived=true`.
- `GET /api/products/:id` — same-Tenant Admin and Salesman for active Products. Archived detail is available only to the Admin through this API. [Firebase reads](../../../server/README.md#firebase-product-read-contract) expose only active Products.

An archived Product cannot be edited or selected for a new Order until restored. See the [executable contracts](../../../packages/shared/src/schemas/product.schemas.ts) and [catalog demo](../../../server/README.md#product-catalog).

### Shop

- `POST /api/shops` — active Admin or Salesman. Submit `submissionId`, `name`, `primaryPhone`, `referenceLocation` and optional `addressLine`.
- `PATCH /api/shops/:id` — Admin, or the registering Salesman while the Shop is rejected. Submit `submissionId`, `expectedVersion` and user-field replacements. A location replacement must be the complete tagged union.
- `POST /api/shops/:id/resubmit` — the registering Salesman submits `submissionId` and `expectedVersion` to move a rejected Shop back to pending approval.
- `POST /api/shops/:id/approve` and `/reject` — Admin. Submit `submissionId` and `expectedVersion`. Rejection requires a reason.
- `POST /api/shops/:id/reference-location/confirm` — Admin. Submit `submissionId`, `expectedVersion` and `expectedReferenceLocationRevisionId` from the reviewed Shop. The [confirmation transaction](../../../server/README.md#shop-location-confirmation) appends the decision and updates the Shop projection while preserving the original evidence.
- `POST /api/shops/:id/archive` and `/restore` — Admin. Submit `submissionId` and `expectedVersion`. Only restore can change an archived Shop. Approval stays unchanged.
- `GET /api/shops` — Admin may list all same-Tenant records. Salesmen see only Available Shops. The server rejects a pending or rejected status filter from a Salesman on this endpoint.
- [`POST /api/shops/map`](../../../server/README.md#shop-map) is a read-only area query. Send numeric `north`, `south`, `west` and `east` bounds in the JSON body. Latitude must increase from south to north. Longitude bounds must differ and may cross the date line. Edges are inclusive. Optional fields are `search` (name prefix), `approvalStatus` and `includeArchived` (`"true"` or `"false"`). No submission ID, sort or cursor applies. Admin can include archived Shops. A Salesman can only see approved, non-archived Shops.
- The [map response](../../../packages/shared/src/schemas/shop.schemas.ts) contains `shops` and `hasMore`. It returns up to 50 matches after applying Tenant, role, area and name filters. Each item contains `id`, `name`, `addressLine`, `approvalStatus`, `archivedAt` and `referenceLocation` with latitude and longitude only. Phone, registration and evidence details stay out of the pin response. Narrow the area or search when `hasMore` is true.
- `GET /api/shops/submissions` and `/api/shops/submissions/:id` — Salesman only. Return the caller's own non-archived registrations, including approved Shops. The [submission contract](../../../packages/shared/src/schemas/shop.schemas.ts) requires `rejectionReason` while rejected and `null` otherwise.
- `GET /api/shops/:id` — Admin may read all same-Tenant records. Salesmen may read Available Shops and their own non-archived submissions. The standard Shop includes the current location revision, confirmation and trust state. It omits rejection reasons.
- `GET /api/shops/:id/review` — Admin only. Read the current Shop, registrant, latest rejection reason and a bounded page of lifecycle events. The [review API](../../../server/README.md#shop-review) retains the same Shop identity through resubmission.

Approval, rejection, resubmission, confirmation, archival, and restoration are not generic PATCH fields. Commands validate the current state and expected version atomically. See the [executable Shop contracts](../../../packages/shared/src/schemas/shop.schemas.ts) and [lifecycle examples](../../../server/src/__tests__/shop-lifecycle.test.ts).

## Mutability and audit rules

- Names, price, phone, and address are replaceable current values; actor/time/version record each edit.
- IDs, Tenant, creator/registrant, creation times, and historical events are immutable.
- Location evidence is append-only; only the current-location pointer changes.
- Approval and archive histories are append-only. A current status is a projection of valid events, not permission to delete old events.
- Product and Shop writes use `expectedVersion`; conflicts return `409` with the current representation.
- All same-entity checks and writes occur in one transaction. Check every referenced document belongs to the authenticated Tenant.

## Explicit field disposition

The following are not accepted by v1 create/update APIs and must not enter the clean v1 baseline. They remain non-authoritative prototype residue until that baseline replaces the current schema:

- Shop `ownerName`, additional owners/contacts, images, classifications, credit terms, and contact preferences: FUT-06.
- Product images, SKU/barcode, category, unit/packaging variants, description, physical attributes, and minimum-order rules: FUT-06.
- Tenant/Shop tax identifiers and Product/Order tax classifications, rates, components, or totals: FUT-10.
- Product `stockQuantity`, availability badges, reservation, decrement/restoration, warehouses, and production capacity: FUT-03.

`DEC-032` excludes every tax field and statutory document from v1. They can enter scope only if the complete [`FUT-10`](../../future-enhancements.md#fut-10--statutory-invoicing-and-tax-model-discovery) model is promoted; a standalone `taxRate` is not a valid incremental addition. No listed field is implicitly promised for a later release.

## Privacy and access

- Primary phone and exact coordinates are sensitive Tenant data. Return them only to authorized same-Tenant Admins and Salesmen who can legitimately access the Shop.
- Retailer public links, notifications, analytics, error messages, and application logs must not expose Shop coordinates, device location metadata, full phone values, or User identifiers.
- Visit reviewers may see the reference revision and Visit evidence needed to make the decision; normal catalog views do not receive historical location revisions.
- Archive is not erasure. Normal Product/Shop/User operations do not hard-delete historical business records; only the governed `DEC-036` path may pseudonymize, seal, or purge eligible data.

### Retention and erasure contract

[`DEC-036`](./decision-log.md#dec-036--v1-uses-governed-retention-pseudonymization-and-delayed-tenant-erasure) and [`ADR 0004`](../../adr/0004-governed-retention-and-erasure.md) define the fixed v1 policy:

1. While a Tenant is active, its Orders, Payments, Refunds, and minimal explanatory audit history remain retained. Minimal history preserves opaque identities/relationships, event/outcome, server time, required reason, policy version, and purge receipt where applicable; it does not justify retaining raw evidence or contact details.
2. A Visit's raw live-camera photo and precise GPS readings become purge-eligible one year after final automatic acceptance or Admin approve/reject resolution. An open review, dispute, or explicit legal hold blocks execution. After purge, retain only the non-reconstructive evidence/outcome summary accepted in `DEC-036`; the current operational Shop Reference Location remains a separate Shop fact while the Tenant is active.
3. Reversible User deactivation denies access immediately but retains identity for reactivation. Permanent offboarding is terminal: revoke sessions, credentials, and invitations immediately, replace personal fields with non-identifying values, and preserve only the opaque User ID/role needed for factual provenance. The sole Admin of an active Tenant cannot use this path.
4. Tenant closure has a restricted 30-day grace/cancel period. Final closure revokes all remaining access and public tokens, pseudonymizes Users, and erases eligible Tenant/database/object data. Only records carrying an explicit applicable legal category/basis plus an end or review date may remain sealed outside normal product/API access.
5. The server derives resolution, `purgeAfter`, holds, closure, sealing, worker state, and receipts; no client supplies them. A bounded idempotent application worker rechecks eligibility, coordinates database/token/object removal, and safely retries partial failure. Notification rows are operational projections, not audit authority.
6. Backup/PITR generations age out under a bounded deployment schedule documented before production. A restored generation must reapply completed purge/tombstone records before it can serve product traffic.

V1 has no arbitrary record-delete endpoint, record-by-record privacy centre, Tenant-configurable retention settings, or Admin-editable legal-hold dates. These exclusions do not weaken legitimate access/export obligations that may be implemented operationally under applicable law.

## Required invariants

1. Every newly created Shop has exactly one current reference-location revision before its Registration transaction commits.
2. No client can select Tenant, creator, registrant, receipt time, approval, confirmation, trust, archive actor, or audit actor.
3. A current location revision belongs to the same Shop and Tenant and is never mutated in place.
4. `trusted` implies Admin-confirmed plus every location-quality predicate above; the reverse is true at the accepted v1 policy version.
5. Manual, geocoded, legacy, approximate, mocked, and unknown-mock locations are never trusted.
6. Shop approval does not imply location trust; location trust does not imply Shop approval.
7. Historical Visit evidence references the exact immutable location revision used at evaluation.
8. A Product price change never changes an existing submitted Order line or total.
9. Product or Shop archival never deletes or rewrites historical business records.
10. Order acceptance and quantity are independent of stock or availability data.
11. Normal routes and document writes cannot bypass retention eligibility, hold, sealing, or purge-worker rules.
12. Pseudonymization preserves opaque provenance but never preserves the former User's original email, phone, or display name in ordinary projections.

## Migration and rollout

Under `DEC-038` and [ADR 0006](../../adr/0006-firestore-and-provider-auth.md), use Firestore with fresh documents only. Do not import, delete or modify prototype databases.

1. Commit rules, indexes and executable document contracts. The Admin SDK applies Tenant and lifecycle invariants in transactions. The React Native Firebase SDK reads only authorized projections. No direct client writes.
2. Verify fresh fixtures, isolation, competing writes and retries in the local emulator and CI. Validate the deployed rules and indexes in a protected hosted environment before release.
3. Review forward changes to durable documents and preserve submitted snapshots, history and retention obligations. Optional Documenso signing takes a recipient email only on request. It adds no required Shop, Product or Order input.

## Payload examples

```json
{
  "submissionId": "28e08d77-9030-4414-9b35-eae3321d1ea3",
  "name": "Laundry Soap 1 kg pack",
  "sellingPrice": "125.50"
}
```

```json
{
  "submissionId": "e103c8ef-5647-4562-944b-bca6e34954bc",
  "name": "Shree General Store",
  "primaryPhone": "+919876543210",
  "addressLine": "12 Market Road, Andheri East",
  "referenceLocation": {
    "source": "device_current",
    "latitude": 19.119697,
    "longitude": 72.84642,
    "requestedAccuracy": "high",
    "reportedHorizontalAccuracyM": 12.4,
    "fixTime": "2026-09-01T10:15:30+05:30",
    "permissionPrecision": "precise",
    "mockedSignal": "not_mocked"
  }
}
```

The second payload creates a pending, untrusted location revision. It becomes trusted only after a separate Admin confirmation of that exact revision.

Product and Shop fields accepted on 1 September 2026. Storage and optional signing references updated on 17 December 2026. Later enrichment must follow `FUT-06`; changes to these v1 fields require an explicit contract revision rather than ad hoc additions.
