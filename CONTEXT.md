# Context

## Domain Glossary

### Actors

- **Admin** (Business Administrator): The Tenant's single active administrative User in v1, created with the Tenant. “Business owner” describes this persona, not a separate Owner role. The Admin uses a globally unique email verified through Google or Apple. The Admin works on laptops/desktop and tablet, manages Salesmen, approves Shops, and monitors Order operations.
- **Salesman** (Field Salesman): A field worker visiting retail shops to collect soap orders. Uses a mid-to-low range Android phone in bright daylight; the initial release requires connectivity, with offline operation deferred.
- **Retailer** (Shop Owner): A store owner who has no dedicated app account in the initial release and views Order Summaries, tracking, and cancellation options through a secure link manually shared by an Admin or the Order's Salesman Creator.

### Core Entities

- **User**: An authenticated Admin or Salesman who belongs to exactly one Tenant. A User's email identity is unique across the platform. Every additional User created or invited after Tenant signup is a Salesman in v1.
- **Sign-in session**: Better Auth identifies the User through Google or Apple. A Firebase read session depends on the same live session and active Tenant membership. Business actions always require server acknowledgement.
- **Tenant**: A business organization (e.g., a soap manufacture/distribution company). All data is scoped to one Tenant. In v1, it has exactly one active Admin and zero or more Salesmen; the sole Admin cannot be deactivated, deleted, demoted, replaced, or transferred through a normal product workflow.
- **Tenant Settings**: Admin-managed business policy that applies to one Tenant. Visit Session timeout defaults to 30 minutes and may be configured in whole minutes from 5 through 30 for newly started Sessions.
- **Shop** (Outlet): A retail store identified in v1 by its name, primary phone, optional one-line address, and required Shop Reference Location. Its approval status is pending approval, approved, or rejected; a rejected Shop remains the same Shop and may be corrected and resubmitted.
- **Shop Registration**: The provenance linking a Shop to the User who first added it. Registration does not grant ownership, assignment, or exclusive service rights.
- **Shop Reference Location**: The current coordinate and capture provenance recorded for a Shop. Every new Shop Registration includes a reference location, but that location remains untrusted unless it separately satisfies the Trusted Shop Location policy.
- **Shop Reference Location Revision**: An immutable version of a Shop Reference Location. A location replacement creates a new current Revision, while each historical Visit Attempt retains the exact Revision used for its verification.
- **Trusted Shop Location**: An Admin-confirmed Shop reference coordinate captured through `High`/`Highest` current location with its source and reported horizontal accuracy of 30 metres or better. Only a Trusted Shop Location is eligible for automatic Visit verification; geocoded, manual, legacy, or accuracy-less coordinates remain untrusted until separately validated.
- **Available Shop**: An approved, non-archived Shop that any active Salesman in the same Tenant may visit.
- **Archived Shop**: A Shop unavailable for new Visits or Orders while retaining its approval state and complete business history. An Archived Shop may be restored by an Admin.
- **Visit Attempt**: A Salesman's submitted physical check-in at an Available Shop. Failed verification does not discard the attempt; it remains reviewable with both location readings, reported accuracy, fix and capture times, permission/mock signals, calculated distance, live-camera evidence, notes, and failure reasons.
- **Visit Session**: The bounded period between starting and completing work at an Available Shop. A Shop may have at most one active Visit Session at a time; it finishes with an Order, explicit completion without Order, or the Tenant-configured timeout of no more than 30 minutes.
- **Force-Closed Visit Session**: A Visit Session ended early by an Admin with a recorded reason. It releases the Shop without becoming a completed Visit or losing its evidence and history.
- **Visit**: A Visit Attempt accepted either automatically through evidence verification or manually by an Admin. Automatic verification requires on-time completion, a Trusted Shop Location, a live-camera photo, precise permission, and two `High`/`Highest` current readings taken at least 3 seconds apart. Both readings must independently be within 50 metres of the Shop, report accuracy of 30 metres or better, be no more than 60 seconds old when evidence is captured, and have reported centres no more than 50 metres apart. Any failed, missing, approximate, mocked, inconsistent, or insufficient signal requires Admin review. The acceptance method remains visible so an Admin-approved Visit is not represented as GPS-verified.
- **Visit Photo Evidence**: A photo captured live through the app camera during a Visit Attempt; gallery and file uploads are not evidence. The photo and both location readings must each be 0–60 seconds old at evidence capture for automatic verification. Upload time does not count. A missing or stale photo requires Admin review but does not prevent submission.
- **Order**: A Tenant-owned purchase for a Shop submitted by an authorized User or intake channel and presumed accepted by the Retailer unless cancelled. Its Shop, provenance, item contents, prices, and totals are immutable after submission; fulfilment, Holds, Payments, and cancellation remain separate evolving concerns.
- **Order Item Snapshot**: The immutable Product identity, Product name, INR unit selling price, quantity, and line subtotal captured when an Order is submitted. Later Product edits or archival do not rewrite it; correcting submitted contents requires whole-Order cancellation and a new Order.
- **Order Creator**: The authenticated User who actually submitted a manually entered Order. Creator provenance is immutable and factual; it is not Salesman ownership or optional performance credit.
- **Order Intake Method**: How the Retailer's instruction was received, such as in person or by phone. It is independent of the Order Creator and any related Visit.
- **Order Fulfilment**: The operational progress of an Order through Not Started, Preparing, Ready for Dispatch, Dispatched, and Delivered. Preparing begins fulfilment, Dispatched means the goods have physically left the warehouse, and Holds pause progress without becoming fulfilment stages.
- **Fulfilment Correction**: An audited correction used when the recorded fulfilment stage did not match what actually happened. It preserves the mistaken event and does not represent a return, reopen Retailer cancellation rights, or silently reverse payment or notification effects.
- **Retailer Cancellation Window**: The first 24 hours after an Order is accepted by the system. During this maximum window, the Retailer may cancel directly before fulfilment starts or request cancellation after fulfilment starts but before dispatch; dispatch closes the normal Retailer cancellation path.
- **Admin Cancellation**: A reason-required cancellation of a whole Order by an authorized Admin at any point before Dispatched, regardless of the Retailer Cancellation Window. Salesmen have no direct post-submission cancellation authority in v1, and post-dispatch issues are not cancellations.
- **Cancellation Request**: A Retailer's request for Admin review when they seek cancellation after fulfilment has started but before dispatch. It is distinct from a cancelled Order and from the Order's fulfilment state.
- **Cancellation Hold**: A pause on further fulfilment created by a valid Cancellation Request. It remains until Admin approves the request and cancels the Order or rejects it and releases this hold, even when the Retailer Cancellation Window has since ended.
- **Visit Review Hold**: A pause on fulfilment for an Order linked to a Visit Attempt that requires Admin review. Direct phone Orders and Orders linked to accepted Visits do not receive this hold; Admin acceptance of the Visit releases only this hold.
- **Order Review Hold**: A pause on fulfilment that replaces the Visit Review Hold when Admin rejects the linked Visit but has not yet decided the independent Order. Admin must explicitly release the Order for fulfilment or cancel it; resolving this hold does not resolve any other hold.
- **Product**: One Tenant-owned sellable offering or pack, identified in v1 by a name and INR selling price and selected as an Order line. Inventory and richer catalog metadata are outside the initial release.
- **Archived Product**: A Product unavailable for new Order Items while its historical Order Item Snapshots remain unchanged. An Admin may restore it unless its active name now conflicts.
- **Payment**: An immutable record asserting that an amount was collected against an Order by an authorized Admin or Salesman. It counts immediately without a separate Admin reconciliation step; multiple Payments may contribute to the Order total, while any later factual error is represented separately.
- **Payment Correction**: An Admin-only, append-only record that sets a Payment's effective amount before the Order's first Refund. The original Payment and every Correction remain immutable, the latest Correction determines the effective amount, no money moves, and the first Refund permanently closes this correction path.
- **Payment Status**: The Order-level summary derived from its cumulative effective Payments: Unpaid when nothing has been collected, Partially Paid when the paid total is below the Order total, and Paid when the total is fully covered. It remains distinct from Refund Status after cancellation.
- **Pending Collection Filter**: An Order-list filter for Unpaid or Partially Paid Orders with a positive collectible balance. Cancellation sets the collectible amount to zero while preserving historical Payment Status. Any amount to return appears under Refund Status.
- **Refund**: A positive amount actually returned to the Retailer after an Order is cancelled. Any active same-Tenant Admin or Salesman may record it immediately, regardless of who created the Order, registered the Shop, or recorded its Payments; multiple partial Refunds may settle the collected amount without rewriting Payments.
- **Refund Status**: A Cancelled Order's repayment summary: Not Required when nothing was collected, Due when none of the collected amount has been refunded, Partially Refunded when only some has been returned, and Refunded when it has all been returned.

### Tangible Artifacts

- **Order Summary**: A printable, shareable, non-statutory representation of an Order's immutable items and commercial total plus its current operational and payment/refund status. It is explicitly not a tax invoice, has no invoice number or tax fields, and does not replace any statutory document the business issues outside the app.
- **Order Status Link**: A secure public link manually shared with the Retailer after Order submission to view the Order Summary, tracking, minimal Refund progress, and cancellation options while policy permits. It is not confirmation, proof of delivery, or a Refund action because Retailer acceptance is presumed at submission and Refunds are recorded internally.
- **Manual Link Share**: A User-initiated sharing of an acknowledged Order's Status Link. An Admin may share any same-Tenant Order and a Salesman may share only an Order they created; the action creates no delivery or receipt status and does not change Order acceptance or the Retailer Cancellation Window.
- **Optional Order signature**: After submission, the Admin or Salesman Creator may offer the shop owner a separate Documenso signing link for the immutable Order Summary. The Retailer can decline or take no action. The Order is already accepted and its cancellation window continues unchanged.

## Product diagnostics

Umami receives only approved outcome and diagnostic fields through the app server when reporting is enabled. A reported outcome cannot establish a sale, payment, Visit or user identity. The server acknowledgement and business records remain authoritative. See [DEC-044](./docs/audit/2026-08-31/decision-log.md#dec-044--umami-reporting).

## Example Dialogue

**Domain expert:** “A Salesman registered this Shop with a phone number and reference location; that records provenance, not an assignment.”

**Developer:** “If the location changes, the Shop receives a new Reference Location Revision and becomes untrusted until the new evidence is confirmed. Earlier Visits keep their original Revision.”

**Domain expert:** “Correct. Likewise, changing a Product's name or selling price does not rewrite a submitted Order. If its contents were entered incorrectly, cancel the whole Order and submit a new one.”

**Developer:** “And if that cancelled Order was paid, the Payment remains in history while actual money returned is recorded through one or more Refunds.”

**Domain expert:** “Whichever active Salesman actually returns that money records the Refund; it does not need approval or change who created the Order.”

**Developer:** “Can the Admin invite another Admin or hand over the Tenant?”

**Domain expert:** “Not in v1. Every additional member is a Salesman, and the sole Admin recovers access through their Google or Apple account. Multi-Admin roles and ownership transfer belong to [`FUT-09`](./docs/future-enhancements.md#fut-09--multi-admin-and-tenant-ownership-transfer-discovery).”

**Developer:** “Should the Retailer document be called an Invoice because it shows prices and totals?”

**Domain expert:** “No. V1 produces an Order Summary with no tax fields and labels it as not a tax invoice. Any statutory invoice is issued outside this app unless [`FUT-10`](./docs/future-enhancements.md#fut-10--statutory-invoicing-and-tax-model-discovery) is promoted later.”

**Developer:** “Does submitting an Order automatically message the Retailer?”

**Domain expert:** “No. Submission starts the Order and cancellation clock; the Admin or Salesman Creator manually shares its Status Link afterward. Automatic delivery belongs to [`FUT-11`](./docs/future-enhancements.md#fut-11--automatic-retailer-link-delivery-discovery).”

**Developer:** “Does the shop owner need to sign before the Order can proceed?”

**Domain expert:** “No. Once the server accepts the Order, staff can fulfil it under the usual rules. Request a signature only if useful, including for phone Orders.”

## Design System

The app uses the **Warm Tactile Industrial** design system. See the Stitch project for full visual specifications.

- Warm parchment canvas (`#fbfaf9`) — physical, paper-like quality
- White cards (`#ffffff`) with 1px stone inset borders (`#f2f0ed`) — no floating shadows
- Midnight (`#121212`) primary CTAs, Ember Orange (`#ff3e00`) accent
- Inter for UI text, Fraunces 500 for display headlines
- 4px base spacing unit, 10px standard radius, pill-shaped interactive elements
