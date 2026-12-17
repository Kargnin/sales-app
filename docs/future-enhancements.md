# Future enhancements

Reviewed 17 December 2026

This is the canonical register for capabilities deliberately excluded from the initial release. An item listed here is not a current requirement, implementation gap, or acceptance blocker. Moving an item into active scope requires a fresh product decision, explicit acceptance criteria, and placement in the implementation backlog.

## Initial-release boundary

The initial product verifies field activity, manages Shops and Users, captures Orders, tracks fulfilment and payment information, and gives Retailers a secure Order status/cancellation surface. It is not an inventory, manufacturing, warehouse, accounting, or general ERP system.

In particular, Order acceptance is independent of on-hand stock. This matches the intended small-business workflow: an Order may be taken first and production or procurement may begin afterward.

[ADR 0006](./adr/0006-firestore-and-provider-auth.md) and the [decision log](./audit/2026-08-31/decision-log.md) place Firestore, Better Auth with Google and Apple, optional Documenso signing and opt-in Umami reporting in v1. DEC-044 covers JavaScript errors and Android 11+ crash categories. Native iOS crash reporting, raw dumps and session replay are outside this scope. Scoped read caching and targeted prefetch remain in scope. Offline mutations remain deferred.

Retention is likewise current scope under `DEC-036` and [`ADR 0004`](./adr/0004-governed-retention-and-erasure.md), not a future feature. V1 has one fixed governed policy and simple Admin offboarding/Tenant-closure commands; per-Tenant retention customization, a record-by-record privacy centre, and self-service export/deletion workflows are not implied and require a fresh product decision if evidence later justifies them.

## Status vocabulary

- **Deferred**: deliberately excluded from the current release, with no implementation commitment.
- **Considering**: worth investigating, but not yet an accepted future capability.
- **Promoted**: approved for a named milestone and moved into the active backlog.
- **Declined**: considered and intentionally rejected; retained to prevent repeated ambiguity.

## Deferred capability register

| ID       | Capability                                             | Status   | Current position                                                                                                                                                                                                                                                                                                                                          | Re-entry gate                                                                                                                                                               |
| -------- | ------------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FUT-01` | Offline field operation and synchronization            | Deferred | DEC-010 and DEC-042 permit scoped warm reads and private draft recovery. Business writes still need online acknowledgement.                                                                                                                                                                                                                               | Test reconnects, conflicts, revoked access, concurrent Visits, duplicate submissions and media before enabling sync.                                                        |
| `FUT-02` | In-app signature drawing and bespoke signature storage | Deferred | Optional signing through Documenso is already in scope under DEC-041. No Order requires a signature.                                                                                                                                                                                                                                                      | Consider native capture only with a demonstrated need and an accepted privacy and retention policy.                                                                         |
| `FUT-03` | Inventory management                                   | Deferred | `DEC-021`; no availability checks, stock reservation, decrement, restoration, stock-based Order rejection, or stock side effects belong to the initial scope.                                                                                                                                                                                             | Treat it as a separate product project and resolve the inventory model below before changing Order behavior.                                                                |
| `FUT-04` | Explicit Salesman performance attribution              | Deferred | `DEC-020`; factual Order Creator and Visit provenance must not be repurposed as optional sales credit.                                                                                                                                                                                                                                                    | Define auditable attribution rules and reporting purpose without rewriting creator history.                                                                                 |
| `FUT-05` | Returns and fulfilment exceptions                      | Deferred | `DEC-019`; a Fulfilment Correction fixes recorded facts and is not a return, recall, failed delivery, or reverse-logistics workflow.                                                                                                                                                                                                                      | Define real-world exception states and their payment, notification, and audit consequences as an independent workflow.                                                      |
| `FUT-06` | Richer Product and Shop master data                    | Deferred | `DEC-023`; the accepted v1 Product fields are name and INR selling price, while Shop uses name, primary phone, optional one-line address, and mandatory reference location. Multiple contacts/owners, media, taxonomies, variants, physical attributes, and other business-specific metadata are excluded unless another accepted requirement needs them. | Promote only when observed use or a promoted invoicing, connector, reporting, or fulfilment requirement identifies concrete data and its purpose.                           |
| `FUT-07` | Submitted Order amendments                             | Deferred | `DEC-025` supersedes the briefly accepted `DEC-024` model. Order entry is editable before submission; afterward commercial contents and provenance are immutable, partial cancellation does not exist, and correction uses whole-Order cancellation plus a new Order.                                                                                     | Promote only if observed correction frequency justifies the versioning, repricing, authorization, Payment, Hold, cancellation-window, public-link, and evidence complexity. |
| `FUT-08` | Post-Refund financial corrections                      | Deferred | `DEC-029`; v1 permits Admin Payment Correction only before the first Refund. It has no Refund correction/reversal, post-Refund Payment Correction, over-refunded balance, chargeback, clawback, cross-Order settlement, or accounting reconciliation workflow.                                                                                            | Promote only after observed cases justify a complete immutable adjustment and settlement-exception model.                                                                   |
| `FUT-09` | Multi-Admin and Tenant ownership transfer              | Deferred | `DEC-031`; v1 has exactly one active Admin created with the Tenant, no separate Owner role, and no ordinary Admin invitation, promotion, deactivation, deletion, delegation, or in-product handover command. Every additional User is a Salesman.                                                                                                         | Promote only after observed operational need and one accepted design for authority, cardinality, recovery, transfer, audit, and migration.                                  |
| `FUT-10` | Statutory invoicing and tax model                      | Deferred | `DEC-032`; v1 creates only an Order Summary explicitly labelled as not a tax invoice. It has no tax inputs/calculation, statutory invoice identity/numbering, tax-specific master data, credit/debit notes, or filing/e-invoice integration.                                                                                                              | Promote only with qualified business/accounting input and one accepted jurisdiction-specific document, calculation, correction, reporting, and migration model.             |
| `FUT-11` | Automatic Retailer-link delivery                       | Deferred | `DEC-033`; v1 creates the secure link after Order submission but relies on repeatable User-initiated sharing. There is no SMS/WhatsApp provider, automatic trigger, template, retry queue, delivery/receipt status, reminder, or delivery-dependent Order state.                                                                                          | Promote only when observed missed/manual-share cost justifies one accepted channel, consent/contact, trigger, provider, retry, security, audit, and fallback model.         |
| `FUT-12` | Interactive Admin web maps                             | Deferred | `DEC-034`; native mobile maps remain, but embedded interactive map browsing, markers, and location picking are excluded from v1 desktop/web and E2E acceptance. Web Admin uses the otherwise-supported Shop/location workflows plus explicit non-map alternatives.                                                                                        | Promote only when observed Admin need justifies a provider, licensing and key model, privacy boundary, performance budget, accessibility alternative, and test matrix.      |
| `CON-01` | Inbound WhatsApp/Meesho connectors                     | Deferred | Admin and connected Salesman core must be accepted first; inbound ingestion is separate from automatic outbound Retailer-link delivery in [`FUT-11`](#fut-11--automatic-retailer-link-delivery-discovery). See the [detailed connector design](./phase5-connectors-spec.md).                                                                              | Define connector/system actors, channel provenance, validation, review, idempotency, and partial-import behavior.                                                           |

## FUT-01 — Offline field operation and synchronization

Preserve stable resource IDs, revisions and submission IDs so future synchronization can reconcile local edits with server receipts. Evaluate the selected Firebase SDK’s persistence behavior on each supported platform before introducing a durable queue. Test airplane mode, restart and account changes on real devices. Do not let synchronization bypass server authorization, pricing, Visit evidence or payment rules.

## FUT-03 — Inventory management discovery

### Explicitly absent from the initial release

- Products do not promise or expose authoritative availability.
- Order placement does not read an inventory balance and is never rejected for insufficient stock.
- Order creation does not reserve or decrement stock.
- Cancellation, Shop rejection, fulfilment changes, and Fulfilment Correction do not restore or otherwise mutate stock.
- Product lists and quantity controls must not claim that an item is in stock or unavailable.
- The existing `products.stockQuantity` field is a legacy, non-authoritative field. Current-scope contracts and interfaces should deprecate or hide it; it must not quietly become business logic.

### Questions required before re-entry

1. Is the business tracking finished goods, raw materials, production capacity, procurement, or more than one of these?
2. Is stock Tenant-wide or split by warehouse/location, batch, or unit of measure?
3. Are Orders make-to-stock, make-to-order, backordered, partially fulfilled, or split across production runs?
4. What creates an inventory movement, and which adjustments require a reason and audit trail?
5. When—if ever—does an Order reserve availability, and when is that reservation released?
6. How do cancellation, returns, damaged goods, and reconciliation affect inventory?
7. How are initial balances and any legacy `stockQuantity` values migrated and verified?

No inventory code should be added until these questions have an accepted design. The current Order lifecycle should remain extensible, but it must not carry speculative stock states or side effects.

## FUT-06 — Richer Product and Shop master data

The current database, client types, and prototype forms are implementation evidence, not the accepted Product or Shop specification. Do not retain, complete, or expose a field merely because it already exists. Current interfaces use the [minimal v1 contracts](./audit/2026-08-31/minimal-v1-data-contracts.md); prototype-only columns stay hidden and non-authoritative until the clean v1 baseline removes them under `DEC-037`.

Examples to validate through real use before promotion include multiple Shop contacts or owners, business classification, contact preferences, credit terms, Product SKUs or barcodes, managed categories, packaging or unit variants, images and descriptions, physical attributes, and minimum-order rules. This is a discovery list, not a promised roadmap.

Before adding a field, establish:

1. Which observed workflow and User needs it, and whether it is required or optional.
2. Its precise meaning, cardinality, validation, ownership, and edit history.
3. Its privacy, retention, search, reporting, and access implications.
4. How existing records are migrated or defaulted without inventing data.
5. Whether Order items must snapshot its value so later catalog edits cannot rewrite history.

This enhancement is separate from `FUT-03`: richer catalog or Shop metadata does not introduce inventory, production, warehouse, or availability behavior. Tax identifiers and classifications remain excluded unless [`FUT-10`](#fut-10--statutory-invoicing-and-tax-model-discovery) is promoted, and connector-specific identifiers enter only if `CON-01` is promoted.

A Shop Reference Location and the provenance/trust data required by `DEC-011` are core v1 workflow data, not part of this enhancement.

## FUT-07 — Submitted Order amendment discovery

### Explicitly absent from the initial release

- Submitted Product lines, quantities, prices, totals, Shop, Creator, intake method, and Visit linkage cannot be edited.
- There is no partial cancellation, Order Revision, amendment permission, current-revision pointer, or amendment-specific repricing/notification behavior.
- A mistake is corrected by cancelling the whole Order through an authorized path and submitting a separate Order with its own identity, public link, cancellation window, and lifecycle.
- The cancelled original remains intact in history; the replacement is not presented as a revision.

### Questions required before re-entry

1. Which observed mistakes are common enough that cancellation and re-entry are materially harmful?
2. Which roles may amend, at what fulfilment/Payment/Hold boundaries, and how are concurrent commands serialized?
3. Are existing line prices preserved, are changed/new lines repriced, or is the complete Order repriced?
4. How are immutable revisions, amendment reasons, actors, public links, notifications, Order Summaries, any future statutory documents, and audit history represented?
5. Does a material amendment restart the Retailer Cancellation Window or require explicit Retailer acknowledgement?
6. How do Payments, refunds/credits, Cancellation Requests, Visit review, signatures, and future connectors bind to a particular version?

Do not introduce submitted-Order mutation piecemeal. Promotion requires one accepted lifecycle design covering all of these interactions.

## FUT-08 — Post-Refund financial correction discovery

### Explicitly absent from the initial release

- A Payment cannot be corrected after the first Refund has been recorded against its Order.
- Refund records cannot be edited, voided, deleted, reversed, or replaced; another positive Refund may be added only within the current refundable balance.
- There is no negative Refund, chargeback, clawback, over-refunded state, amount owed back by the Retailer, cross-Order credit, or accounting reconciliation workflow.
- Operational notes must not be used to silently alter the effective Payment or Refund totals.

### Questions required before re-entry

1. Which post-Refund mistakes or real money movements have occurred often enough to justify product support?
2. Are corrections immutable replacements, compensating adjustments, reversals, or a separate settlement-exception case?
3. How are over-refunded, under-refunded, chargeback, and Retailer-owes-business balances represented without rewriting history?
4. Which roles may act, what approval is required, and what must the Retailer see or be told?
5. How do corrections affect Order documents, reporting, exports, and any later accounting integration?
6. How are retries and concurrent Payment, Correction, and Refund commands serialized without duplicate or contradictory financial effects?
7. How are legacy inconsistent balances remediated without rewriting history or inventing a money movement that did not occur?

Do not add a generic ledger-edit endpoint. Promotion requires an accepted model that preserves every original Payment, Correction, and Refund while keeping effective balances explainable.

## FUT-09 — Multi-Admin and Tenant ownership transfer discovery

### Explicitly absent from the initial release

- There is no separate Owner role or hidden Owner permission tier.
- A Tenant cannot have a second, delegated, or equal Admin.
- Salesmen cannot be promoted to Admin, and the Admin cannot be demoted.
- Ordinary Team management has no Admin invitation, deletion/deactivation, or in-product Tenant handover/ownership-transfer command. Governed Tenant closure/erasure follows `DEC-036` and does not transfer or replace the sole Admin; platform security suspension remains a separate operational policy.
- The sole Admin recovers access through their linked Google or Apple account with a verified, globally unique email. Team management cannot replace the Admin.
- Loss of access to the linked provider has no self-service v1 bypass and must fail closed; any future emergency recovery belongs to this enhancement rather than silently creating or promoting an Admin.
- The Team interface presents the Administrator separately as read-only identity information and manages only Salesmen.

### Questions required before re-entry

1. What observed workflow requires another privileged User: shared ownership, temporary delegation, functional management, succession, or emergency recovery?
2. Are additional privileged Users equal Admins or named roles with granular permissions, and which server policies differ?
3. Which invariant prevents a Tenant from losing its last privileged account under the proposed future role model during concurrent deactivation, demotion, deletion, invitation, or transfer actions?
4. How are Admin invitations accepted, and does ownership transfer require confirmation by both the current and incoming account?
5. If an Owner role is introduced, what happens when that Owner is inactive, unavailable, deceased, disputed, or has lost access to email? How does that differ from emergency recovery for the current sole-Admin/business-owner persona?
6. Which audit events and security notifications are required for privilege grants, revocations, recovery, and ownership changes?
7. How are existing Tenants and any anomalous zero-Admin or multi-Admin data migrated without silently choosing or demoting a User?

Do not add another `admin` value through a generic member form. Promotion requires one accepted authority and recovery model enforced by the server and database, with the client only presenting the permissions it receives.

## FUT-10 — Statutory invoicing and tax model discovery

### Explicitly absent from the initial release

- The app does not call any output an Invoice, Tax Invoice, Bill of Supply, credit note, debit note, receipt voucher, or other statutory document.
- The Order Summary is visibly labelled “Not a tax invoice”; its Order reference is not an invoice number or financial-year series.
- Product, Shop, Tenant, Order, and Order Item contracts contain no tax rate, GSTIN, HSN/SAC, UQC, place-of-supply, taxable-value, reverse-charge, exemption, cess, or tax-component fields.
- The app does not calculate, collect, split, round, report, file, or reconcile CGST, SGST, IGST, cess, or any other tax.
- Cancellation and Refund behavior creates no credit/debit note or statutory tax adjustment in v1.
- Any legally required invoice or tax document is produced outside this application.

### Questions required before re-entry

1. Which legal entity and registration scheme issues the document, in which jurisdiction(s), and which qualified accountant/legal requirements govern it?
2. At what business event is the statutory document issued, and how are Order identity, document identity, issue date, and supply date kept distinct?
3. How are Tenant-specific consecutive financial-year series allocated atomically and kept unique under concurrent issuance?
4. Which immutable supplier, recipient, billing/delivery address, registration, and place-of-supply facts must be snapshotted?
5. Which Product classification, HSN/SAC, UQC, taxable-value, discount, inclusive/exclusive-price, exemption, reverse-charge, and tax-rate facts are required?
6. How are CGST/SGST/IGST/cess selection, per-line/document rounding, totals, and corrections calculated and verified?
7. How do Order cancellation, Refunds, returns, corrections, and any future amendments create credit/debit notes without rewriting issued documents?
8. Which e-invoice, e-way-bill, return/reporting, export, accounting-system, retention, and access obligations apply at the Tenant's actual thresholds?
9. How are legacy Orders treated without fabricating statutory documents, tax classifications, or historical liabilities?

Use current official guidance as input when this work is promoted, including [CBIC tax-invoice rules](https://cbic-gst.gov.in/gst-invoice-rules.html) and the [GST Portal taxpayer guide](https://tutorial.gst.gov.in/downloads/news/welcome_kit_for_new_taxpyers.pdf), but validate the Tenant's then-current obligations with a qualified professional. Do not reintroduce a standalone `taxRate` field or rename the Order Summary as an Invoice before this complete model is accepted.

## FUT-11 — Automatic Retailer-link delivery discovery

### Explicitly absent from the initial release

- Order submission, fulfilment, cancellation, Payment, Correction, and Refund events do not automatically send SMS, WhatsApp, push, email, or another external message to the Retailer.
- There is no outbound messaging provider, provider credential/configuration surface, approved-template model, background delivery queue, retry schedule, or delivery callback.
- Orders have no pending-send, sent, delivered, read, failed, or undeliverable state, and no Order transition waits for delivery.
- There is no automatic reminder, resend policy, escalation, or event-specific Refund message.
- A Manual Link Share is repeatable but is not stored as proof that the Retailer received or opened it.
- Inbound WhatsApp/Meesho Order ingestion remains a separate capability under `CON-01`; internal User Notifications are also separate from Retailer delivery.

### Questions required before re-entry

1. Which observed missed-share or operational cost justifies automation, and which event should trigger the first message?
2. Which channels are supported, and what contact eligibility, preference, consent, opt-out, and jurisdiction-specific rules apply?
3. Which Order, cancellation, fulfilment, Payment, and Refund events deserve a message rather than relying on the live Status Link?
4. Which provider, approved templates, locales, sender identities, environment configuration, and cost controls are required?
5. How are idempotency, retries, rate limits, provider outages, delivery callbacks, undeliverable contacts, and duplicate prevention represented?
6. How do token expiry/revocation, link regeneration, forwarded links, message logs, sensitive data, and retention interact?
7. Which roles may resend or inspect delivery history, and what can a Salesman see versus the Admin?
8. Does Manual Link Share remain the fallback, and how does the UI avoid claiming delivery when only a share sheet was opened?

Do not add a provider call directly to Order routes. Promotion requires a separate outbound delivery boundary with explicit authorization, idempotency, observable outcomes, and failure isolation; Manual Link Share remains independent unless a later accepted decision changes it.

## FUT-12 — Interactive Admin web-map discovery

### Explicitly absent from the initial release

- Desktop/web Admin acceptance does not require an embedded interactive map, markers, panning, viewport filtering, clustering, “near me,” “fit all,” or an interactive location picker.
- Web interfaces do not show a map toggle, modal picker, map preview, or tappable coordinate placeholder that implies unavailable map behavior. These controls are absent rather than simulated.
- Native mobile maps remain in scope, and the rest of the responsive Admin web experience is not deferred.
- Web Admins use search, Shop lists and details, address and coordinate display, location trust and Visit evidence, supported reference-location proposal paths such as browser current-location capture or address-derived/manual coordinates, and an external Open in Maps action.
- Shop Reference Location, its provenance and trust, and Visit evidence/verification remain required server-owned rules regardless of presentation. Web cannot weaken, bypass, or fabricate them.
- V1 has no web-map provider selection, browser map API key, map-specific licensing/telemetry arrangement, or embedded-web-map E2E acceptance case.

### Questions required before re-entry

1. Which observed Admin workflow cannot be handled adequately by search/list/detail, explicit location facts, evidence review, and an external map link?
2. Which provider and rendering library meet licensing, pricing, key-restriction, quota, availability, and supported-browser requirements?
3. Which capabilities are actually needed: read-only markers, spatial search, clustering, viewport queries, route context, or coordinate picking?
4. How do browser permission states, current-location capture, address-derived/manual proposals, and the Trusted Shop Location rules interact without implying false trust?
5. What Shop volume, marker density, network conditions, and device/browser matrix define the performance budget?
6. What keyboard, screen-reader, contrast, reduced-motion, and equivalent non-map experience is required?
7. Which coordinates or other location data reach the provider, and what privacy, consent, retention, logging, and Tenant-isolation constraints apply?
8. Which E2E cases prove supported behavior and honest fallback when the provider, key, browser capability, or network is unavailable?

Do not couple Shop-location or Visit-verification policy to a future map provider. Promotion requires an explicit web presentation boundary with secure environment-specific keys, bounded data loading, accessible non-map equivalents, and failure behavior that never invents a coordinate or trust state.

## Maintenance rule

When another feature is intentionally deferred:

1. Give it a stable ID and add it to the register.
2. State what is explicitly outside current scope so absence is not reported as a defect.
3. Record the evidence or decision that would justify reconsidering it.
4. Link any detailed design document rather than duplicating that design here.
5. Update the active backlog, product scope, decision log, and staleness review in the same change.
