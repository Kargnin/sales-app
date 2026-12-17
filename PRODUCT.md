# Product

## Users

Our primary users are:

1. **Business Administrator** (Business Owner persona): The Tenant's single active Admin in v1, created during Tenant signup. They work on laptops and desktop screens, often checking field activity, approving new Shops, and monitoring Order progress. They need absolute clarity, ease of management, and reliable operational views. “Owner” is not a separate application role in the initial release.
2. **Field Salesmen**: Workers on the move visiting small retail shops to collect soap orders. They use mid-to-low range mobile devices in bright daylight. They need a highly visible, reliable, fast mobile interface with explicit connected, retry, and failure states.
3. **Retailers**: Store owners who view Order Summaries, tracking, and cancellation options through secure links manually shared by an Admin or the Order's Salesman Creator. They do not have a dedicated account in the initial release.

## Product Purpose

The app supports field visit verification, Shop management, Order capture, fulfilment tracking, payment recording, and Retailer-facing Order information. Visit evidence that cannot be verified automatically remains reviewable by an Admin rather than being discarded.

Success means that Salesmen can record genuine connected field activity quickly, Admins can review evidence and manage Orders accurately, and Retailers can understand or cancel an Order through a secure link.

## Initial Release Scope

The initial release is an online field-order capture and tracking application. It uses a Product catalog but does not manage inventory, manufacturing, warehouse availability, or production capacity. Orders may be accepted before goods are produced or procured, so stock never blocks Order submission and cancellation has no stock side effect.

Under `DEC-031` and `DEC-039`, Tenant signup atomically creates one active Admin with a globally unique email verified by Google or Apple. Better Auth manages sign-in and sessions. Recovery uses the linked provider. There is no app password or separate reset flow. The Admin can create or invite Salesmen and manage their access. Team commands cannot create another Admin, demote, deactivate or replace the sole Admin, or transfer ownership. Loss of provider access does not create a bypass.

Order entry remains editable until submission. Once the server acknowledges submission, the Order's Shop, provenance, item contents, prices, and totals are immutable; fulfilment, Holds, Payments, and cancellation continue through their own controlled workflows. An authorized Admin may cancel a whole Order before Dispatched with a required reason regardless of the Retailer's 24-hour window; Salesmen have no direct post-submission cancellation action. Incorrect contents require cancellation and a new submission with its own identity, public link, and Retailer Cancellation Window. Submitted-Order amendments and partial line cancellation are deferred to future discovery.

Cancelling a paid or partially paid Order does not erase what was collected and does not wait for repayment. Any active same-Tenant Admin or Salesman who actually returns money may record one or more partial Refunds directly from the Order without approval or reconciliation; no separate Refund screen, assignment, Visit, or evidence step is required. The Cancelled Order separately shows Not Required, Due, Partially Refunded, or Refunded. Before the first Refund, an Admin may correct a mistaken Payment amount with a required reason while preserving history; the first Refund locks Payment Corrections in v1. The Retailer link shows only read-only Refund Status, refunded amount, and amount still due back, and recording a Refund triggers no separate notification workflow.

Under `DEC-032`, the only v1 Retailer document is a printable/shareable **Order Summary**, visibly labelled as not a tax invoice. It shows the Order reference and submission time, business and Shop names, immutable item names, quantities, selling prices, line subtotals, commercial Order total, and the public-safe fulfilment, Payment, Refund, and cancellation information already allowed by the secure link. The Order reference is not an invoice number. V1 stores or calculates no GST/tax rate, GSTIN, HSN/SAC, taxable value, place of supply, or tax component; any statutory invoice is issued outside the app.

Under `DEC-033`, v1 never delivers the Order Status Link automatically. After server-acknowledged submission, the Admin may manually share any same-Tenant Order and the Salesman Creator may manually share their own Order through the device's available apps or copy the link. Sharing is repeatable but is not tracked as sent, delivered, or received; it does not gate Order validity, change presumed Retailer acceptance, or move/restart the 24-hour cancellation window. If nobody shares the link, the Retailer has no public self-service access for that Order. Provider-based delivery, retries, delivery status, reminders, and templates are deferred.

Under `DEC-034`, embedded interactive Admin maps remain available on native mobile but are not a v1 desktop/web or end-to-end acceptance requirement. This does not defer the broader Admin web experience: search, Shop lists and details, address and coordinate display, location trust and Visit evidence review, reference-location proposals through browser current-location capture or address-derived/manual coordinates as the accepted contract permits, and an external Open in Maps action remain in scope. Web must hide map toggles, pickers, and previews instead of presenting a non-functional or misleading map substitute. The backend Shop-location and Visit-evidence rules are identical across clients; full embedded web-map parity is deferred.

Under `DEC-038` and [ADR 0006](./docs/adr/0006-firestore-and-provider-auth.md), Cloud Firestore is the sole database. React Native uses the Firebase SDK for authorized reads. The server applies domain commands through Admin SDK transactions. Cache bounded read results on device and prefetch likely next views within the authenticated User and Tenant. Clear private state on sign-out or account change. Never queue offline writes or report success before server acknowledgement.

Under [DEC-044](./docs/audit/2026-08-31/decision-log.md#dec-044--umami-reporting), explicitly enabled releases send selected workflow outcomes and sanitized errors to Umami through the app server. JavaScript errors can include the release and numeric bundle positions. Android 11 and later can also report runtime and native crash categories on the next enabled launch of the same release. Earlier Android versions and iOS have JavaScript reporting only. Keep personal data, business records, credentials, raw stacks, location, media and private links out of reports. Reporting failures must leave core workflows usable.

Under `DEC-041`, an Admin or the Salesman Creator can optionally ask a shop owner to sign via Documenso after submission. Share the separate signing link manually. Request a recipient email only for this optional action, never as a Shop or Order requirement. No email is sent automatically. The signature covers the immutable submitted Order Summary. Unsigned, declined, expired or failed requests do not affect acceptance, cancellation rights, fulfilment, amounts, Payments, Refunds or Visit verification.

Under `DEC-036` and [`ADR 0004`](./docs/adr/0004-governed-retention-and-erasure.md), an active Tenant retains Orders, Payments, Refunds, and the minimal audit history needed to explain them. Raw Visit photos and precise GPS evidence become purge-eligible one year after the Visit's final automatic or Admin review resolution, but an open review, dispute, or legal hold prevents purge. Permanently offboarding a Salesman revokes access immediately, then pseudonymizes personal details while preserving an opaque actor reference; reversible deactivation remains distinct. Tenant closure has a 30-day grace period, then eligible Tenant data is erased and only records with an explicit legal retention basis are sealed outside normal product access until that obligation expires. V1 uses server-derived purge eligibility and an idempotent application worker, with no per-record self-service deletion or Tenant-configurable retention system; backups age out on a documented bounded schedule.

Shop and Product capture use the accepted [minimal v1 data contracts](./docs/audit/2026-08-31/minimal-v1-data-contracts.md). A Product contains a name and INR selling price. A Shop contains a name, normalized primary phone, optional one-line address, and mandatory reference-location proposal; location trust remains server-derived and requires qualifying evidence plus Admin confirmation. Existing prototype fields are not requirements. After the complete core workflow is exercised with real users, recurring needs can promote richer master data through versioned schema changes.

Offline operation, inventory management, submitted-Order amendments, richer Product/Shop master data, post-Refund financial exceptions, [multi-Admin/ownership transfer](./docs/future-enhancements.md#fut-09--multi-admin-and-tenant-ownership-transfer-discovery), [statutory invoicing/tax](./docs/future-enhancements.md#fut-10--statutory-invoicing-and-tax-model-discovery), [automatic Retailer-link delivery](./docs/future-enhancements.md#fut-11--automatic-retailer-link-delivery-discovery), [embedded Admin web-map parity](./docs/future-enhancements.md#fut-12--interactive-admin-web-map-discovery), inbound Order connectors, optional performance attribution, and returns/fulfilment exceptions are tracked in [Future enhancements](./docs/future-enhancements.md), not as current acceptance requirements.

## Brand Personality

- **Utilitarian**: Efficient, hyper-focused on productivity, zero wasted space.
- **Trustworthy**: Professional, predictable, solid.
- **Frictionless**: Fast, explicit connected workflows with honest loading, retry, and connectivity states.

## Anti-references

- Over-decorated, flashy SaaS dashboards that hide actual information behind heavy card outlines and neon gradients.
- Generic "AI templates" with dark-blue backdrops and neon borders.
- Floating popups, heavy animations, and display fonts where data tables and form labels are concerned.

## Design Principles

1. **Familiarity as an Affordance**: Align with category-defining tools (Linear, Raycast) that prioritize keyboard navigability, high density, and clean structure.
2. **Daylight Visibility First**: High contrast contrast ratios and robust typography sizing ensuring legibility in bright field environments.
3. **Restrained but Committed Accentuation**: Use active state color cues solely to direct user workflows, not for decoration.

## Accessibility & Inclusion

- Strict WCAG AA contrast compliance for high-glare field environments.
- Optimized for Expo/React Native on representative mid-to-low range Android devices, with responsive Admin layouts.
- Support for low-bandwidth loading states (Skeleton loaders).
