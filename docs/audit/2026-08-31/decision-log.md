# Product decision log

Updated 17 December 2026

> **Current decisions.** DEC-038, DEC-039, DEC-041 and DEC-044 cover Cloud Firestore, Better Auth, optional Documenso signing and Umami. Earlier implementation findings and superseded decisions are historical. See [current status](./implementation-status.md) for delivery progress.

This is the durable record of decisions made while reviewing the implementation audit. `CONTEXT.md` remains the concise domain glossary; this file records rationale, trade-offs, and effects on the implementation backlog.

## Resolved decisions

### DEC-001 — User email identity is global

**Status:** Accepted

**Decision:** A User belongs to exactly one Tenant, and a User's email is globally unique across the platform.

**Why:** Provider sign-in, invitation and account recovery must resolve one unambiguous User. Supporting one person in several Tenants would require an explicit Account-and-Membership model rather than duplicated User rows.

**Consequence:** Reserve the normalized verified email transactionally in Firestore. Resolve subsequent sign-ins by linked provider identity. Reject ambiguous, conflicting or unverified identities safely. A future multi-Tenant account would need an explicit membership model.

**Recorded in:** `CONTEXT.md`, `FND-01`, `FND-05`, and risk `AUTH-01`.

### DEC-002 — A rejected Shop is corrected and resubmitted

**Status:** Accepted

**Decision:** Rejection does not end or replace a Shop. The Admin supplies a rejection reason; the Salesman corrects the same Shop and explicitly resubmits it from rejected to pending approval.

**Why:** Keeping one Shop identity prevents duplicate outlets, preserves history, and gives both roles a traceable correction workflow.

**Consequence:** Generic Shop editing cannot change approval status. Rejection reason and transition history must be retained, only permitted fields may be changed while rejected, and resubmission must be an explicit authorized lifecycle command.

**Order safety.** Only an approved, unarchived Shop can receive an Order. A pending Shop normally has zero Orders. If an open Order exists for it, rejection cancels that Order in the same transaction under `DEC-026` and `DEC-027`. The Admin's reason, actor and time explain each cancellation. Orders already cancelled or dispatched, including deliveries, retain their history.

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-00`, `ADM-01`, and `ADM-03`.

### DEC-003 — Shops are archived and restored, not hard-deleted

**Status:** Accepted

**Decision:** Archival is separate from Shop approval. An Archived Shop is hidden from active workflows and cannot receive new Visits or Orders, but it retains its prior approval state and all history; an Admin may restore it. Existing Orders continue independently and are not cancelled by archival.

**Why:** Shops participate in Visits, Orders, Payments, Order Summaries, and approval history. Deleting them would destroy or distort the business record, while conflating archive with rejection would lose the meaning of both states.

**Consequence:** Normal product flows never hard-delete a Shop, including unused duplicates. Permanent erasure is limited to `DEC-036`'s governed retention operation. Queries default to active Shops, historical projections retain Archived Shops, and restore returns the previous approval state.

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-01`, `ADM-04`, and risk `DATA-02`.

### DEC-004 — Shops are not assigned to Salesmen

**Status:** Accepted

**Decision:** A Shop records the User who first registered it for provenance only. Every active Salesman in the same Tenant may service every approved, non-archived Shop; there is no Shop-to-Salesman assignment or territory relationship.

**Why:** Operations require several Salesmen to service the same Shop. Exclusive assignment would encode a restriction the business does not have and would make Shop access and reassignment unnecessarily complex.

**Consequence:** The Salesman experience uses **Available Shops** for all approved, non-archived tenant Shops and **My Submissions** for Shops that User registered. `createdByUserId` never grants exclusive access. Historical Visits and Orders retain their actual Salesman actor. Preventing simultaneous work, if required, is a separate Visit concurrency rule and not a Shop relationship.

**Clarified 17 December 2026.** My Submissions includes the Salesman's non-archived registrations even after approval. Show only the current rejection reason. Correcting a rejected Shop preserves that reason until resubmission. Earlier reasons remain in Admin review.

**Recorded in:** `CONTEXT.md`, `FND-01`, Salesman Shop/Visit tasks, and the authorization review.

### DEC-005 — Failed Visit verification is retained for Admin review

**Status:** Accepted

**Decision:** A submitted check-in is retained as a Visit Attempt. Evidence that passes automatic verification becomes a verified Visit; failed or insufficient evidence becomes `review_required`, after which an Admin may accept or reject it. Admin acceptance remains distinguishable from automatic GPS verification.

**Why:** Poor GPS should not erase genuine field activity, but unverified activity must not silently become trusted performance data. Review preserves evidence and gives the Admin an explicit exception path.

**Consequence:** Through final review, Visit evidence retains coordinates, accuracy, capture time, live-camera evidence or its absence/failure reason, notes, and verification failures. A live-camera photo is required for automatic verification under `DEC-006`; its absence sends the Attempt to review. Normal Visit metrics include automatically verified and Admin-accepted Visits while distinguishing their acceptance method; rejected attempts remain auditable. An associated Order is not automatically invalidated by Visit verification failure; `DEC-016`–`DEC-017` define its Visit Review Hold and rejected-Visit Order Review Hold. Gallery/file uploads cannot be used as Visit photo evidence. After resolution, `DEC-036` governs the one-year raw-evidence window, holds, and non-reconstructive retained summary.

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-10`, `SAL-05`, and risk `VISIT-01`.

### DEC-006 — Live photo is required only for automatic Visit verification

**Status:** Accepted

**Decision:** The Visit flow requests a newly captured in-app camera photo and never accepts gallery/file media. Missing photo does not block the Visit Attempt, but it forces `review_required` and prevents automatic verification; an Admin may still accept or reject it using the remaining evidence.

**Clarified 17 December 2026.** The live-camera receipt must belong to this Salesman, Shop and capture. Apply the same 60-second capture window to the photo and both fixes under DEC-011. This prevents an earlier photo from qualifying with fresh readings. Keep a failed capture or upload reviewable with its reason.

**Framing, 22 December 2026.** Keep the shutter and header outside the live camera frame. Resize the captured image proportionally without cropping. Fit the whole image in the Salesman’s temporary thumbnail and the Admin’s authenticated viewer, preserving the actual aspect ratio. The thumbnail stays in memory and is released on acknowledgement or discard. If the thumbnail fails, retain the valid JPEG for upload. See [the framing checks](./salesman-acceptance.md#visit-photo-framing).

The [Admin Visit detail](../../../packages/shared/src/schemas/visit-detail.schemas.ts) returns `photoDimensions` for an attached, accessible photo and `null` otherwise. The viewer uses the stored width and height to reserve space before the Admin requests the JPEG. This replaces `photoAvailable`. Update the server, shared contract and client together.

**Why:** Live capture is stronger evidence than an imported image, while camera permission, hardware, or capture failures should not erase real field activity.

**Consequence:** The client records camera permission/capture failure as evidence metadata. The server validates media provenance as far as the upload protocol allows, automatic verification requires a live photo, and Admin review clearly shows when and why it is absent.

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-10`, `SAL-05`, and risk `VISIT-01`.

### DEC-007 — A Visit is an explicit Start/Complete Session

**Status:** Accepted

**Decision:** A Salesman starts a Visit Session at an Available Shop and completes it with an Order or an explicit “Finish without Order.” The server permits at most one active Visit Session per Shop at a time.

**Clarified 17 December 2026.** At start the server snapshots the exact Shop reference and trust state. Qualifying evidence produces `pending_completion`. Insufficient evidence produces `review_required`, but the Admin cannot decide until completion. The server automatically verifies only a qualifying Session completed before its deadline while still active, either with its Order or through Finish without Order. A linked Order requiring review receives its Visit Review Hold in the same transaction.

**Why:** An instantaneous check-in or fixed cooldown cannot accurately represent whether another Salesman is still servicing the Shop. A bounded Session makes overlap, duration, abandonment, and Visit-to-Order linkage explicit.

**Consequence:** Starting a Visit requires an atomic Shop-level lease/uniqueness rule. The Session records its actual Salesman, start, completion, evidence, and outcome; Shop Registration provenance remains unrelated. `DEC-008` and `DEC-009` define timeout/force-close behavior, while `DEC-010` defers offline starts.

**Recorded in:** `CONTEXT.md`, `FND-01`, `SAL-01`, `SAL-05`, `SAL-06`, and risk `VISIT-04`.

**ADR:** [ADR 0002: Online Visit Sessions](../../adr/0002-online-visit-sessions.md).

### DEC-008 — Visit Session timeout is Tenant-configurable with a 30-minute ceiling

**Status:** Accepted

**Decision:** Each Tenant has an Admin-managed Visit Session timeout. It defaults to 30 minutes and may be configured in whole minutes from 5 through 30; the server, not the mobile client, applies it. A setting change affects only Sessions started afterward.

**Why:** Visit duration varies by business, but 90 minutes would leave Shops blocked far too long after an abandoned Session. A Tenant policy provides flexibility without allowing an unsafe stale-lock duration.

**Consequence:** Add a typed one-row-per-Tenant Settings model with a validated `visitSessionTimeoutMinutes` field rather than an arbitrary key/value config bag. Admin needs a Settings API/form; Session start captures the effective policy, and expiry uses server time. `DEC-009` defines force-close and late-completion behavior.

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-12`, `SAL-05`, and risk `VISIT-04`.

### DEC-009 — Admin may force-close a Visit Session without discarding late work

**Status:** Accepted

**Decision:** An Admin may force-close an active Visit Session with a mandatory reason, immediately releasing the Shop and notifying the Salesman. Force-closed and expired Sessions are not completed Visits. Late completion data becomes `review_required` and cannot reopen or overwrite the Session; a valid late Order is retained but its Visit linkage is flagged for review.

**Clarified 17 December 2026.** Completion at or after expiry or after force-close always requires Admin review, even when the original evidence qualified. Preserve the original end and reason, record the late completion once and leave any newer Session alone. The one-year evidence period starts once at on-time automatic verification or final Admin decision. Expiry and force-close alone leave an unfinished attempt unresolved and outside the actionable queue. Review the retention of attempts that never receive completion with the owner before release. No new expiry is set here.

**Why:** Admin needs to recover a Shop from a stuck Session, while intermittent connectivity must not cause genuine Visit evidence or Orders to disappear.

**Consequence:** Force-close is an audited terminal transition. The original evidence/history remains through review and then follows `DEC-036`'s evidence-retention boundary; the Salesman receives a notification, and only Admin can perform this action. A Salesman may finish their own Session without an Order but cannot close another Salesman's Session.

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-10`, `SAL-05`, `SAL-07`, and risk `VISIT-04`.

### DEC-010 — The initial Salesman release is online-only

**Status:** Accepted

**Decision:** Offline operation is deferred. The initial release requires an acknowledged server connection to start or complete a Visit Session, register a Shop, and submit an Order.

**Why:** Dependency-aware mutation replay, media queues, conflict resolution, and offline overlap handling would materially expand the first release. Online-only behavior keeps the initial workflow simpler while core Admin and Salesman lifecycle rules stabilize.

**Consequence:** Remove the Field Sync Module from the initial Salesman critical path and place it in a future milestone. The app shows a connectivity-required state instead of pretending an operation succeeded. Temporary network failure must not erase valid credentials, but the initial release does not promise offline operation or queued mutations. DEC-042 specifies the safe draft exception.

**Recorded in:** `CONTEXT.md`, `FND-01`, `FND-03`, Salesman tasks, future task `FUT-01`, and offline risks.

### DEC-011 — Automatic Visit verification uses fresh, quality-gated location evidence

**Status:** Accepted

**Decision:** Automatic verification requires a trusted Shop reference coordinate captured through `High`/`Highest` location with reported horizontal accuracy of 30 metres or better and two newly requested foreground location readings taken at least 3 seconds apart. Each Visit reading must use precise permission, be no more than 50 metres from the Shop, report horizontal accuracy of 30 metres or better, and be no more than 60 seconds old when the Visit evidence is captured; the two reported centres must also be no more than 50 metres apart. The 60-second age is measured at evidence capture, not when a slow upload reaches the server. A live-camera photo remains required by `DEC-006`. A mocked reading, approximate permission, missing or untrusted Shop reference, absent photo, stale/insufficient/inconsistent readings, or failed distance/accuracy check produces `review_required` rather than discarding or automatically rejecting the Visit Attempt.

**Clarified 17 December 2026.** Record `evidenceCapturedAt` when gathering the evidence finishes, before upload. For each fix and for the photo, subtract its capture timestamp from that time. Ages from 0 through 60,000 ms qualify. A future evidence timestamp relative to server receipt or a photo outside that interval requires review. Upload latency does not age the evidence. Session timing is separate and uses the server clock under DEC-008 and DEC-009.

**Why:** Consumer phones are usually substantially better than 30 metres with a clear view of the sky, including hardware older than the initial target devices, but buildings, roofs, multipath, device quality, and Android permission choices produce long error tails. The quality gate therefore protects automatic metrics while the review path preserves genuine field work. Weak data connectivity may delay upload or assisted acquisition; it must not retroactively make a fresh captured fix stale.

**Evidence:** [GPS.gov](https://www.gps.gov/gps-accuracy-0) reports typical open-sky smartphone accuracy around 4.9 metres while warning that buildings, roofs, trees, and reflected signals degrade it. [Android location guidance](https://developer.android.com/develop/sensors-and-location/location/permissions) describes precise location as usually within about 50 metres and approximate permission as far coarser; its reported horizontal [`Location` accuracy](<https://developer.android.com/reference/android/location/Location#getAccuracy()>) is a 68%-confidence radius, not a guaranteed error bound. Tests of 2017–2020 Android phones under forest canopy found device means around 4–10 metres with some 95% tails near 42 metres ([study](https://mdpi-res.com/d_attachment/sensors/sensors-22-01289/article_deploy/sensors-22-01289.pdf)); a severe urban study of a 2018 phone found reliable-fix RMS errors around 15–18 metres but occasional errors beyond 100 metres ([study](https://pmc.ncbi.nlm.nih.gov/articles/PMC8838711/)). These measurements make 30 metres feasible for an automatic gate but not universal enough to reject a Visit.

**Consequence:** Shop location provenance, reported accuracy, confirmation state, and policy version must be retained while they remain operational Shop facts. Through final review, Visit evidence retains both readings, their fix timestamps, age at capture, reported accuracy, permission precision, mocked flag where available, evidence-capture time, server-received time, each Shop distance, the inter-reading separation, photo state/provenance, policy version, and all review reasons. The client requests `High` or `Highest` current location, allows up to 30 seconds to obtain qualifying readings, and never uses a last-known or coarse reading for automatic verification. Session timeout uses server time; location freshness is the captured `ageAtCaptureMs`, never upload latency calculated from `serverReceivedAt`. The server applies the 50 m / 30 m / 60 s policy and preserves failures for Admin review. After final resolution, `DEC-036` makes raw Visit photo/precise GPS evidence purge-eligible at one year unless held while preserving the non-reconstructive outcome/review summary. The defaults should be evaluated against real device telemetry after an initial field pilot before any controlled adjustment.

**ADM-04 implementation.** [Native Shop capture](../../../client/src/features/shops/capture-location.ts) requests a fresh foreground fix at High accuracy and preserves the measured evidence. Missing coordinates cannot create a Shop. The [server](../../../server/README.md#shop-location-confirmation) derives trust only after the Admin confirms the exact current revision. Manual, geocoded, approximate, mocked and unknown-mock proposals remain untrusted. The separate two-reading Visit check belongs to SAL-05. See the [Expo SDK 56 Location reference](https://docs.expo.dev/versions/v56.0.0/sdk/location/).

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-04`, `SAL-04`, `SAL-05`, risks `SHOP-03` and `VISIT-01`, and the implementation-status report.

### DEC-012 — Submitted Orders presume Retailer acceptance

**Status:** Accepted

**Decision:** A successfully submitted Order is presumed accepted by the Retailer immediately. The Retailer does not perform a confirmation action and there is no `awaiting_retailer_confirmation` state. The secure public link is an Order summary, tracking, and cancellation surface. The 24-hour policy is an opt-out/correction policy, not a delayed acceptance period; `DEC-014` defines its maximum-window behavior.

**Why:** The initial product has no Retailer account or dedicated Retailer app. Orders are taken through authorized field and remote channels, so requiring a separate confirmation would introduce a gate that many Retailers cannot complete and would recreate the manual workload the workflow is intended to avoid.

**Consequence:** “Retailer accepted” is the default commercial meaning of a submitted Order, not a fulfilment status or a synonym for Admin approval. Creator, intake method/channel, and optional Visit provenance must still be retained. Any Visit/Admin review is a separate processing hold and must not be presented as waiting for Retailer approval. Remove the planned confirm endpoint and confirmation screen; expose only a minimal secure summary/tracking/cancellation contract. `DEC-014`–`DEC-017` define Retailer cancellation behavior and Visit-linked exception review, while `DEC-027`–`DEC-030` define the minimal Refund/Correction effects and public summary. Inventory has no initial-release effect under `DEC-021`.

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-06`–`ADM-08`, `SAL-06`, and `RET-01`–`RET-02`.

### DEC-013 — Retailer signature capture is deferred

**Status:** Superseded by DEC-041 on 17 December 2026. The original decision follows for historical context.

**Decision:** The initial release will not capture or store a Retailer signature. Retailer acceptance remains presumed at Order submission under `DEC-012`, including for Orders taken by phone.

**Why:** Signature capture adds drawing UI, sensitive media storage, privacy/retention policy, and rules that bind the signature to the exact Order contents. It would still be unavailable for legitimate phone Orders and is not necessary for the simple initial workflow.

**Consequence:** Do not add signature fields, skip reasons, media storage, review rules, or Salesman/Admin signature UI to the initial backlog. `FUT-02` retains it as a possible enhancement. Before reviving it, decide how evidence is tied to the immutable server-priced submitted Order and who may view or retain it; if `FUT-07` amendments are ever promoted, their effect on existing evidence must be resolved first. Signature policy must never invalidate a phone Order or silently remove cancellation rights.

**Recorded in:** `FND-01` and future task `FUT-02`.

### DEC-014 — Retailer cancellation uses a 24-hour maximum window

**Status:** Accepted

**Decision:** The Retailer Cancellation Window lasts 24 hours from server-acknowledged Order submission. Within that window, the Order Status Link cancels immediately only while fulfilment is Not Started. Once fulfilment reaches Preparing but before Dispatched, the link creates a Cancellation Request for Admin review rather than cancelling the Order directly. At or after Dispatched, or once 24 hours have elapsed, the normal Retailer link no longer offers cancellation; post-dispatch issues belong to a later return/support flow. `DEC-018` defines these fulfilment states.

**Why:** A guaranteed 24-hour direct-cancellation right would require delaying every Order's fulfilment for 24 hours or supporting recall after operational work has begun. The maximum-window model lets unstarted mistakes be corrected immediately without making warehouse work automatically reversible.

**Consequence:** The server must evaluate the 24-hour deadline and authoritative fulfilment state atomically when the Retailer acts, using server time. A race between starting fulfilment and direct cancellation must produce exactly one valid outcome. Direct cancellation and Cancellation Request are separate commands; both retain requested time, actor/token provenance, reason if collected, outcome, deciding Admin where applicable, and audit history. The window governs Retailer self-service; `DEC-026` separately permits reason-required Admin Cancellation before Dispatched regardless of this deadline. `DEC-015` defines the pending-request hold and `DEC-027`–`DEC-030` define Refund/Correction effects and the public summary. Cancellation does not mutate stock in the initial release under `DEC-021`.

> **Existing implementation gap:** The shared constant currently says two hours, while Order creation writes a 24-hour timestamp. The public endpoint directly cancels any eligible Order other than `dispatched` or `delivered`; the model has no fulfilment-start boundary, Cancellation Request, or Admin review path. The accepted rule must replace those conflicting behaviors in the Order Lifecycle Module rather than adding another route-level check.

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-06`–`ADM-08`, `RET-01`–`RET-02`, risk `ORDER-02`, the implementation-status report, and the documentation-staleness review.

### DEC-015 — A Cancellation Request holds fulfilment until Admin decides

**Status:** Accepted

**Decision:** Creating an eligible Cancellation Request atomically applies a Cancellation Hold that prevents every further fulfilment transition, including dispatch. A request submitted within the Retailer Cancellation Window remains valid after that window ends and never expires merely because Admin reviews it later. Admin approval cancels the Order; Admin rejection removes the Cancellation Hold and resumes from the preserved fulfilment state.

**Clarified 17 December 2026.** After rejection the Retailer may make a fresh request only while still eligible within the original 24 hours. A retry with the previous submission ID cannot open another Hold. If the Admin separately cancels an Order with a pending request, record the request as superseded and retain the original history.

**Why:** Without an immediate hold, warehouse work could advance or dispatch while Admin is reviewing a valid request, defeating the review path. Expiring an already-submitted request at 24 hours would also make the outcome depend on Admin response time rather than the Retailer's timely action.

**Consequence:** Request creation, eligibility checking, and hold placement must be one transaction. Admin decision must be idempotent, audited, and reason-required, and a dispatch/request race must produce exactly one winner. The Cancellation Hold is an independent reason: approving or rejecting it must not accidentally clear a Visit or other Admin review hold on the same Order. There is no automatic request expiry; Admin needs a visible actionable queue and in-app notification. Approval cancels immediately and applies `DEC-027`–`DEC-030` when money was collected. The secure link reflects the decision, while `DEC-033` keeps its delivery manual. It has no inventory side effect in the initial release.

> **Existing implementation gap:** The current Order model has one overloaded status and no Cancellation Request or independent hold records. The public cancellation endpoint directly changes the Order to `cancelled`, so it cannot preserve the pre-hold fulfilment state, block dispatch during review, compose multiple hold reasons, or record an Admin decision.

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-06`–`ADM-08`, `RET-01`–`RET-02`, risk `ORDER-02`, and the implementation-status report.

### DEC-016 — Order review is exception-only and driven by Visit evidence

**Status:** Accepted

**Decision:** Orders do not wait for routine Admin approval. A direct phone Order or an Order linked to an automatically verified or Admin-accepted Visit is eligible for fulfilment immediately unless another hold applies. When an Order is linked to a `review_required` Visit Attempt, it receives an independent Visit Review Hold that blocks fulfilment. The Retailer Cancellation Window still starts at Order submission. Admin acceptance of the Visit automatically releases only the Visit Review Hold.

**Why:** Requiring Admin to approve every Order would create a high-volume queue without improving the normal trusted path. Exception-only review directs attention to Orders whose Visit evidence is actually uncertain while preserving the Order as an independent, Retailer-accepted business record.

**Consequence:** The initial model needs no broad `autoApproveOrders` Tenant Setting: the happy path already proceeds without manual approval. Order creation/Visit completion must atomically link the records and create the Visit Review Hold when required. Hold reasons compose, so Visit acceptance cannot release a Cancellation Hold or any other restriction. Admin and Salesman views must explain that fulfilment is waiting on Visit review, not Retailer acceptance. `DEC-017` defines the rejected-Visit path.

> **Existing implementation gap:** Orders have no `visitId` or hold model (`server/src/db/schema.ts:127-148`). Creation derives `pending_approval` from the Shop's approval state and otherwise writes `confirmed` (`server/src/routes/orders.routes.ts:415-427`), conflating Shop approval, Order review, and fulfilment. The API therefore cannot apply an exception-only Visit Review Hold, release it when a Visit is accepted, or leave direct phone/verified-Visit Orders on the no-approval path explicitly.

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-06`, `ADM-07`, `ADM-10`, `SAL-05`–`SAL-06`, risk `ORDER-04`, and the implementation-status report.

### DEC-017 — A rejected Visit sends its independent Order to explicit review

**Status:** Accepted

**Decision:** Rejecting a Visit Attempt never automatically cancels its linked Order. The rejection atomically resolves the Visit Review Hold and creates an Order Review Hold without opening a fulfilment gap. The Order remains Retailer-accepted but cannot progress until Admin explicitly either releases it for fulfilment or cancels it, with an audited reason. Either action resolves only the Order Review Hold; every other hold remains authoritative.

**Why:** Invalid or insufficient Visit evidence does not prove that the Retailer never placed the Order; the Order could still be commercially genuine, including through subsequent phone verification. Automatic cancellation would violate the accepted independence of Visit and Order, while automatic release would ignore the reason for review.

**Consequence:** Visit rejection and hold replacement must be transactional and retain both hold histories. Releasing the Order leaves the Visit rejected and allows fulfilment only when no other holds remain. Cancelling uses the Order Lifecycle's explicit Admin cancellation path and does not rewrite the Visit outcome. The Admin Order review queue must show Visit evidence/rejection context and require a reason for either decision. `DEC-027`–`DEC-030` apply when money was collected; the secure link reflects the result, `DEC-033` keeps its delivery manual, and cancellation has no inventory side effect in the initial release.

> **Existing implementation gap:** The current schema has neither Order-to-Visit linkage nor hold records, and the Visit routes have no Admin evidence-review lifecycle. Generic Order status mutation can move directly among enum values, so there is no atomic rejected-Visit handoff, separate release/cancel command, required review reason, or protection for unrelated holds.

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-06`, `ADM-07`, `ADM-10`, `SAL-05`–`SAL-07`, risk `ORDER-04`, and the implementation-status report.

### DEC-018 — Fulfilment follows one separate five-stage progression

**Status:** Accepted

**Decision:** Order Fulfilment is a separate axis with the normal forward progression `not_started → preparing → ready_for_dispatch → dispatched → delivered`. `preparing` is the exact point at which fulfilment starts. `ready_for_dispatch` means packed and awaiting transport; `dispatched` means the goods were physically picked up and left the warehouse, so there is no separate `picked_up` stage. Admin controls fulfilment transitions in the initial release.

**Why:** Retailer acceptance, review Holds, payment, cancellation, and physical fulfilment answer different questions. Combining them in one status makes cancellation boundaries ambiguous and permits unrelated actions to overwrite one another. The five stages provide enough operational visibility without duplicating pickup and dispatch.

**Consequence:** A new Order begins at Not Started whether or not a Hold exists. Any active Hold blocks fulfilment advancement but does not alter the fulfilment stage. Cancelled is a terminal Order outcome, not a fulfilment stage; payment status remains independent. Preparing switches Retailer action from direct cancellation to Cancellation Request under `DEC-014`, and Dispatched closes the normal Retailer cancellation path. Each transition records server time and Admin actor for the timeline. Generic status assignment must be replaced by named, authorized transition commands. `DEC-019` defines correction behavior.

> **Existing implementation gap:** `orders.status` currently combines `pending_approval`, `confirmed`, `cancelled`, `dispatched`, and `delivered` in one enum and lacks Preparing and Ready for Dispatch (`server/src/db/schema.ts:140-148`). The Admin status route accepts any different enum value from any current state (`server/src/routes/orders.routes.ts:569-623`), so it allows arbitrary forward/backward jumps, ignores Holds, records no transition actor/timestamp history, and uses `confirmed` as “approved by admin.”

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-06`–`ADM-08`, `SAL-06`–`SAL-07`, `RET-01`–`RET-02`, risk `ORDER-05`, and the implementation-status report.

### DEC-019 — Fulfilment mistakes use an audited correction, not a backward transition

**Status:** Accepted

**Decision:** Normal fulfilment commands only advance one step along the graph in `DEC-018`; there is no generic backward transition or status setter. When the recorded stage is factually wrong, Admin may use a separate **Correct Fulfilment State** command to set the authoritative actual stage. It requires explicit confirmation and a reason, preserves the mistaken event as superseded rather than deleting it, and records the correcting Admin and server time.

**Why:** Human entry mistakes need a repair path, but an ordinary backward transition would rewrite operational history and could accidentally recreate cancellation rights or undo side effects. A correction states that the recorded data was wrong; a real shipment return or delivery exception states that the world changed and therefore belongs to a separate future workflow.

**Consequence:** The correction command uses the expected current version/stage so it cannot overwrite a concurrent fulfilment or cancellation action. The corrected current stage may progress normally afterward, but the correction never reopens an expired or previously closed Retailer cancellation path and never silently adjusts payment, refund, or notification records; required compensation is explicit. Public/Salesman timelines may show corrected current information, while the internal audit timeline retains both the superseded event and correction reason. Actual returns, recalls, and failed deliveries are not represented by this command.

> **Existing implementation gap:** `PATCH /api/orders/:id/status` is effectively a generic setter: it accepts any different enum value, requires no reason or expected version, overwrites the current value, and retains no transition/correction history (`server/src/routes/orders.routes.ts:569-623`). It can therefore move backward silently and cannot distinguish a mistaken record from a real operational reversal.

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-06`–`ADM-08`, `SAL-07`, `RET-01`–`RET-02`, risk `ORDER-05`, and the implementation-status report.

### DEC-020 — Manual Orders retain the factual creator separately from intake

**Status:** Accepted

**Decision:** Every manually entered Order has an immutable Order Creator derived by the server from the signed-in User; clients cannot choose or impersonate it. An Admin-created phone Order records the Admin as Creator, `phone` as the Order Intake Method, and no Visit or Salesman attribution. It does not count toward Salesman performance. Salesman credit is not a separate feature in the initial release; if later required, it must be an explicit audited attribution that never replaces Creator provenance.

**Why:** “Who entered this Order?”, “How did the Retailer place it?”, “Which Visit produced it?”, and “Who receives performance credit?” are different facts. Reusing a `salesmanId` or source label for all four creates false audit history and misleading metrics, especially when Admin enters a phone Order.

**Consequence:** Creator, intake method, and optional Visit linkage use separate fields/contracts. Manual Admin Orders never invent a Salesman and bypass Visit review because no Visit exists; normal Holds and cancellation rules still apply. Historical Creator provenance remains even if the User later becomes inactive. Future WhatsApp/Meesho ingestion must introduce an explicit connector/system actor model rather than fabricating a User; it remains deferred with the connector scope.

**ADM-11 Dashboard.** The [metrics](../../../server/README.md#dashboard-metrics) show all-time non-cancelled Order value and accepted Visits alongside current active Salesman accounts and Shops awaiting approval. The Admin sees the Tenant total, including Admin phone Orders. Personal totals use the actual Order Creator and the Salesman who made each accepted Visit. Shop registration determines which pending submissions a Salesman sees. A later change in account access leaves historical activity intact. The Dashboard makes no period comparison or claim of online presence.

**Recorded in:** `CONTEXT.md`, `FND-01`, `ADM-06`–`ADM-08`, `ADM-11`, `SAL-01`, `SAL-06`–`SAL-07`, `CON-01`, risk `ORDER-06`, and the implementation-status report.

### DEC-021 — Inventory management is outside the initial product scope

**Status:** Deferred

**Decision:** The initial release captures Orders against a Product catalog but does not track inventory or production capacity. Order submission never checks availability, reserves or decrements stock, or fails for insufficient stock. Cancellation, Shop rejection, fulfilment transitions, and Fulfilment Correction have no stock side effects. Inventory management is recorded as `FUT-03` in the canonical [future-enhancements register](../../future-enhancements.md).

**Why:** The target small businesses commonly accept an Order before manufacturing or procuring the goods. Treating the existing scalar as authoritative inventory would impose the wrong workflow and expand this app into inventory/manufacturing management without a defined movement, warehouse, backorder, or production model.

**Consequence:** Product and Order interfaces must not display authoritative stock availability or stock-aware quantity controls. The existing `products.stockQuantity` field, derived stock badges, editable stock UI, and related tests are legacy scope drift to deprecate or hide, not a partially implemented inventory feature to complete. Preserve Order quantity as Retailer demand. Add a regression test proving that positive Order quantities are accepted independently of the legacy field. Any future inventory work requires a separately accepted design and promotion from `FUT-03`.

> **Existing implementation gap:** Product persistence and UI expose `stockQuantity`/derived availability even though Product creation defaults it to zero, while Order creation never reads or mutates it. This labels normally created Products “Out of Stock” without affecting Order placement and can mislead Admins and Salesmen.

**Recorded in:** `PRODUCT.md`, `CONTEXT.md`, `docs/future-enhancements.md`, `FND-01`, `FND-03`, `ADM-05`–`ADM-07`, `SAL-06`, risk `PROD-02`, implementation status, route traceability, and documentation staleness.

### DEC-022 — Salesman Payments count immediately and remain an Order-list concern

**Status:** Accepted

**Decision:** An Admin or Salesman may record the amount actually collected against an Order. The entry control defaults to the full outstanding Order balance and offers a simple Paid in Full action, but the User may edit it to a smaller positive amount. Its maximum is always the current outstanding balance, so earlier partial Payments reduce the next entry's limit. A submitted Payment counts immediately without Admin approval or reconciliation. Cumulative Payments derive the Order's Payment Status: `unpaid` at zero, `partially_paid` below the Order total, and `paid` when the total is fully covered.

**Clarified 17 December 2026.** Pending Collection filters the existing Admin and Salesman Order lists to Unpaid or Partially Paid Orders with a positive amount still collectible. A Cancelled Order retains its historical Payment Status but has zero outstanding to collect. Show any repayment under Refund Status. This adds no status or queue. Show Partially Paid with a text label and yellow indicator.

**Why:** The business needs a quick field record of what the Retailer paid, not a finance reconciliation subsystem. Deriving one status from the recorded amounts keeps the workflow understandable and makes outstanding Orders findable without creating another lifecycle.

**Consequence:** Each Payment must retain the factual recording User and server time. Payment totals and the Order-level status must update atomically and be safe under duplicate or concurrent submissions; both client and server enforce `0 < amount ≤ current outstanding balance`, with the server authoritative. Keep the existing controlled Payment methods and make any transaction reference/notes optional. `DEC-027`–`DEC-030` define actual Refunds, internal roles, pre-Refund-only Correction, and the minimal Retailer projection.

> **Existing implementation gap:** Payment endpoints are Admin-only, no client payment workflow exists, and `payments` stores no recording User. Existing balance checks use floating-point arithmetic and read prior Payments before the transaction, so concurrent submissions can overpay. The current `paymentStatus` values align with the accepted three-state summary, but the role, audit, concurrency, list-filter, and UI behavior do not.

**Recorded in:** `CONTEXT.md`, `FND-01`, `FND-03`–`FND-04`, `FND-07`, `ADM-06`–`ADM-08`, `SAL-06`–`SAL-07`, implementation status, route traceability, risk `PAY-01`, and documentation staleness.

### DEC-023 — Initial Product and Shop contracts are minimal and versioned

**Status:** Accepted

**Decision:** Adopt the [minimal v1 Product and Shop data contracts](./minimal-v1-data-contracts.md). A Product is one sellable offering or pack with a name and decimal-safe INR selling price. A Shop has a name, normalized primary phone, optional one-line address, and mandatory Shop Reference Location proposal. The client supplies location evidence but never trust, identity, Tenant, actor, approval, archive, or confirmation facts. Location replacements are immutable Revisions, and a Visit retains the exact Revision used for verification. Product name and price are snapshotted into Order Items so later catalog changes cannot rewrite history.

**Why:** Modeling every plausible small-business attribute before observing actual use creates form friction, ambiguous data, and migration work without proven value. A small versioned contract allows the complete workflow to ship and makes later schema additions evidence-led.

**Consequence:** `ADM-04` and `ADM-05` implement the accepted contract rather than completing the current prototype surface. Product/Shop images, Shop owner/additional-contact structures, Product SKU/category/unit/description/tax/physical attributes, and other speculative fields are removed or hidden; stock remains outside scope under `DEC-021`. Products and Shops use archive/restore rather than destructive normal deletion, and historical Orders/Visits retain snapshots or exact location revisions. Prototype-only columns are non-authoritative and do not enter the clean v1 baseline under `DEC-037`. Richer master data requires observed need and promotion through [`FUT-06`](../../future-enhancements.md#fut-06--richer-product-and-shop-master-data).

**Recorded in:** `CONTEXT.md`, `PRODUCT.md`, `FND-01`, `FND-03`, `ADM-04`–`ADM-05`, implementation status, risks, and `FUT-06`.

**Accepted field contract:** [Minimal v1 Product and Shop data contracts](./minimal-v1-data-contracts.md).

### DEC-024 — Normal Order editing closes at fulfilment start or first Payment

**Status:** Superseded by `DEC-025` on 1 September 2026

> Preserved only as decision history. Its amendment model is not active scope and must not be implemented for v1.

**Decision:** A submitted Order may be edited only while its Order Fulfilment is Not Started and no Payment has ever been recorded against it. Each eligible edit appends an immutable Order Revision containing its item snapshots, totals, factual amendment author, and server time; it makes that Revision current without changing the Order identity or secure public link, and it never overwrites prior Revisions. The transition to Preparing or recording the first Payment permanently closes the normal edit path. Creation, elapsed time, Visit/Admin review, and a Hold do not by themselves mean fulfilment has started because review and Holds remain separate lifecycle concerns.

An authorized same-Tenant Admin may amend any otherwise eligible Order. An active Salesman may amend only an eligible Order for which they are the immutable original Order Creator. Other Salesmen gain no amendment authority from Shop Registration, Shop access, or prior/future Visits; if the Creator is inactive, only an authorized Admin may amend. The Retailer public link remains summary/tracking/cancellation-only and never exposes editing. Every Revision records the factual amendment author without replacing the original Creator.

This decision settles the fulfilment/Payment eligibility boundary, edit history, and role authority. The editable fields, partial-cancellation behavior, interaction with active Holds, amendment repricing, and effect on the Retailer Cancellation Window remain to be decided.

**Why:** The business needs a simple correction window before production or fulfilment work begins, without allowing ordinary changes after the warehouse has acted on the Order. Reusing the accepted Not Started → Preparing boundary avoids inventing a second ambiguous definition of “started.” A Payment is another commitment boundary: reducing a paid Order can make the collected amount exceed the revised total, while increasing it changes the balance after money was accepted. The initial release has no credit, overpayment, or refund model for normal edits. Allowing the original Creator to fix a fresh mistake avoids needless Admin dependency, while excluding unrelated Salesmen prevents open Shop service rights from becoming permission to alter someone else's transaction. Admin authority preserves operational continuity when the Creator is unavailable or inactive.

**Consequence:** The Order lifecycle must reject normal edit commands once Preparing has begun or any Payment has been recorded, even if a later Fulfilment Correction or Payment correction changes the current projection. The amendment, first-Payment, and Preparing commands must check eligibility and write atomically so concurrent actions cannot both pass against stale state. The server derives the acting User and enforces Tenant, role, active-User, and original-Creator policy; a client cannot nominate either Creator or amendment author. Public and authenticated reads show the current Revision, while authorized audit views retain every earlier Revision and its author. The Admin and Salesman UI must derive edit availability and its lock reason from server policy rather than merely showing an always-active form. Later mistakes use separately audited correction/cancellation/Payment-reversal paths instead of rewriting the submitted Order in place.

> **Existing implementation gap:** The server exposes Order creation, generic status mutation, and Payment entry but no submitted-Order amendment command, amendment history, role/Creator authorization, atomic amendment-versus-Payment/Preparing guard, or server-owned editability projection. The client has neither a completed Order creation flow nor an edit flow.

**Historical trace:** This model was briefly recorded across the active glossary, scope, contract, backlog, status, risk, and staleness documents. `DEC-025` removes those requirements from active scope and retains reconsideration only in `FUT-07`.

### DEC-025 — Submitted Orders are immutable in v1

**Status:** Accepted

**Decision:** Order entry may be changed until it is submitted. Once the server acknowledges submission, the Order's identity, Tenant, Shop, original Creator, intake method, optional Visit linkage, submission time, Order Item Snapshots, prices, quantities, and totals are immutable. Fulfilment, Holds, Payments, cancellation, and their audit events remain separate lifecycle records and projections; changing those through their named commands is not an amendment to the submitted Order.

V1 has no line amendment, quantity edit, partial cancellation, Order Revision, repricing, or submitted-Order edit permission. If submitted commercial contents or provenance are wrong, the whole Order must be cancelled through an authorized cancellation path and a corrected Order submitted separately. The new Order has its own identity, secure public link, Retailer Cancellation Window, and lifecycle; the cancelled Order remains intact in history.

**Why:** The amendment model explored in `DEC-024` required versioned snapshots, role-specific edit authority, repricing policy, Payment and fulfilment races, Hold interaction, Retailer notification/window rules, and signature implications. That complexity is disproportionate before real users demonstrate frequent correction needs. Immutability matches the existing snapshot model, reduces state combinations and data-integrity risk, and makes the review-before-submit boundary clear.

**Consequence:** Clients need a deliberate final review before submission and must never show edit or partial-cancel actions afterward. Server contracts expose no generic Order-content update or line mutation; cancellation plus a new submission is the only current correction path. Existing Product changes never rewrite an Order. `DEC-026`–`DEC-030` define Admin cancellation, Refund tracking/roles, pre-Refund-only Payment Correction, and the public summary. The richer amendment design is retained only as [`FUT-07`](../../future-enhancements.md#fut-07--submitted-order-amendment-discovery).

> **Existing implementation alignment and gap:** The server currently has no submitted-line update endpoint, which aligns with this choice. However, immutability is not stated as an executable contract or protected by focused regression tests, the client lacks a completed final review/submission flow, and the generic lifecycle/cancellation implementation still needs the hardening described elsewhere in this audit.

**Recorded in:** `CONTEXT.md`, `PRODUCT.md`, the minimal v1 data contract, `FND-01`, `FND-03`, `ADM-06`–`ADM-08`, `SAL-06`–`SAL-07`, `RET-01`–`RET-02`, implementation status, documentation staleness, risk `ORDER-07`, and `FUT-07`.

### DEC-026 — Admin may cancel any pre-dispatch Order with a reason

**Status:** Accepted

**Decision:** An authorized same-Tenant Admin may directly cancel a whole Order while its Fulfilment is Not Started, Preparing, or Ready for Dispatch, regardless of the Retailer Cancellation Window and without requiring a Retailer Cancellation Request. A mandatory reason, Admin actor, and server time are retained. Dispatched is the hard boundary: neither Admin nor Salesman uses cancellation at or after Dispatched; those cases belong to the deferred returns/fulfilment-exception scope.

Salesmen have no direct post-submission cancellation action in v1. Retailer self-service remains governed by `DEC-014`–`DEC-015`, while approval of a Retailer Cancellation Request and cancellation after a rejected Visit use the same audited Order cancellation outcome. Existing Holds and request history are preserved rather than erased when the Order becomes Cancelled.

A fully or partially paid Order is still cancellable before Dispatched. Its Payments remain visible and `DEC-027` separately tracks whether the collected amount has been repaid to the Retailer.

**Clarified 17 December 2026.** If a dispatch was recorded by mistake and the goods never left, an audited fulfilment correction can establish the actual pre-dispatch stage. The Admin may then cancel with a separate reason. The recorded dispatch still closes Retailer cancellation and automatic cancellation on Shop rejection. A real shipment or return cannot use this correction path. Correcting a mistaken Preparing entry likewise never restores the Retailer’s direct cancellation option.

**Why:** Immutable submitted Orders need one controlled correction path, and the business Admin must be able to stop an Order before goods leave even after the Retailer's self-service deadline. Restricting the command to Admin, requiring a reason, and closing it at physical dispatch keeps the initial permission and operational boundary simple. Blocking cancellation merely because money was collected would leave a false active Order; cancellation truth and repayment truth must be represented independently.

**Consequence:** Replace generic status assignment with a named, idempotent, optimistic-concurrency-safe Admin Cancellation command. It evaluates the current Order outcome and Fulfilment atomically, records reason/actor/time, prevents any later fulfilment or Payment entry, and produces one Cancelled outcome without deleting submitted contents, Payments, Holds, requests, or audit history. A cancellation/dispatch race has exactly one winner. Paid cancellation applies the independent Refund model in `DEC-027` rather than silently deleting or reversing Payment history.

> **Existing implementation gap:** `PATCH /api/orders/:id/status` lets Admin assign `cancelled` like any other enum value, with no required reason, pre-dispatch transition policy, expected version, cancellation event, Hold/request handling, or repayment tracking (`server/src/routes/orders.routes.ts:569-623`). It can therefore cancel from invalid states and cannot distinguish Admin Cancellation from Retailer or review-driven cancellation.

**Recorded in:** `CONTEXT.md`, `PRODUCT.md`, `FND-01`, `FND-04`, `ADM-06`–`ADM-08`, `SAL-06`–`SAL-07`, `RET-01`–`RET-02`, implementation status, route traceability, documentation staleness, and risks `ORDER-02`, `ORDER-05`, and `PAY-01`.

### DEC-027 — Actual repayments use a separate partial Refund ledger

**Status:** Accepted

**Decision:** Cancelling an Order is immediate and never waits for repayment. Every original Payment entry remains intact in audit history, effective collected totals account for any eligible Correction recorded before the first Refund, and no new Payment may be recorded after cancellation. Money actually returned to the Retailer is recorded as one or more positive Refunds against the Cancelled Order; a Refund never deletes, rewrites, or substitutes for a Payment.

Each Refund is capped at the transactionally current refundable balance when it is recorded. Multiple partial Refunds are valid. A Cancelled Order derives a separate Refund Status: `not_required` when nothing was collected, `due` when money was collected but none returned, `partially_refunded` when some but not all was returned, and `refunded` when the full refundable amount was returned. Payment Status and Refund Status remain separate facts.

A Payment Correction is also separate: it records that a Payment entry itself was factually wrong, preserves the original entry, changes the effective Payment projection, and moves no money. It is never represented as a Refund. `DEC-028` makes its authority Admin-only and `DEC-029` closes the command permanently at the first Refund; richer post-Refund exceptions belong only to `FUT-08`.

**Why:** Paid and repaid are not reliable booleans when Orders can be partially paid or money can be returned in more than one instalment. Keeping immutable collection and repayment facts preserves the audit trail and truthfully represents cases such as ₹1,000 collected, ₹600 returned today, and ₹400 returned later. Separating Payment Correction prevents a data-entry mistake from falsely claiming that money changed hands.

**Consequence:** Add a Refund ledger and derive refunded amount, remaining refundable amount, and Refund Status from effective Payments and Refunds using decimal-safe arithmetic. Each Refund retains its factual recording User, server time, controlled method, and optional reference/notes; creation is idempotent and serialized against the current refundable balance. Cancellation blocks later Payment entry but does not auto-create a Refund. Refunds have no inventory side effect and do not rewrite Visit, Hold, cancellation, or submitted-Order history. `DEC-028` defines who records and sees this ledger.

> **Existing implementation gap:** The database and API contain Payment records and a three-state Payment Status but no Refund records, Refund Status, refundable-balance projection, post-cancellation Payment lock, Payment Correction, or repayment UI. Current generic cancellation can therefore mark a paid Order cancelled without showing that money remains due back to the Retailer.

**Recorded in:** `CONTEXT.md`, `PRODUCT.md`, `FND-01`, `FND-03`, `ADM-06`–`ADM-08`, `SAL-07`, implementation status, route traceability, documentation staleness, and risks `ORDER-02`, `PAY-01`, and `PAY-02`.

### DEC-028 — Refund entry stays direct and role-simple

**Status:** Accepted

**Decision:** Any active same-Tenant Admin or Salesman may record an actual Refund against any Cancelled Order in that Tenant, regardless of who created the Order, registered the Shop, recorded a Payment, or handled an earlier Visit. The Refund counts immediately without Admin approval or reconciliation. The server derives the factual recording User and time; a client cannot nominate another recorder. `DEC-027`'s current-refundable-balance cap and partial-Refund model remain authoritative.

Admins may see the complete Refund history. Salesmen may see the Payment/Refund amounts, status, and history required to return money safely on same-Tenant Orders; internal Payment Correction details remain Admin-only. `DEC-030` limits the Retailer Order Status Link to a minimal Refund summary.

Payment Correction is Admin-only and reason-required; Salesmen cannot correct Payment history. `DEC-029` defines its deliberately narrow v1 boundary. Refund authority does not grant Salesmen Order cancellation, fulfilment, Hold, or Payment Correction authority.

**Clarified 17 December 2026.** A recorder’s own Payment or Refund receipt can include the reference and notes they supplied. Only the Admin sees those fields in history. Salesman history omits both fields and Payment Correction details. Recording a Refund for another Creator grants no share or signature authority.

**Why:** Salesmen often return money in person, and restricting entry to the original Creator or Payment recorder would conflict with the business rule that Salesmen may service the same Shops. Reusing the direct Payment-entry pattern is the smallest truthful workflow: record the real actor and amount, enforce the balance on the server, and avoid assignments, approval queues, or reconciliation states.

**Consequence:** Put Refund entry and history on the existing Order detail and Refund Status filters on the normal Order lists; do not create a separate Refund screen, queue, approval state, signature/photo requirement, Visit requirement, or role-specific ledger model. The simple control defaults to the current refundable balance, permits a smaller positive partial amount, and can offer “Refund in Full.” Authorization requires only an active same-Tenant Admin/Salesman plus an eligible Cancelled Order. `DEC-030` defines the minimal Retailer-facing projection.

> **August audit finding.** The prototype had no Refund workflow. Its Order lists were restricted to the Salesman Creator and its Payment routes were Admin-only.

**Clarified 17 December 2026.** Salesmen can search across Creators using the Due, Partially Refunded and Refunded filters. Each selects Cancelled Orders with positive effective collections in the same Tenant. Other filters and unfiltered Salesman history retain Creator scope. Archiving a Shop preserves its Order snapshots and Refund access. Sharing and signing still require the Admin or Creator.

**Clarified 21 December 2026.** On a Cancelled Order created by someone else, a Salesman can see the submitted items, effective collections, amounts already returned and remaining refundable balance. The [history API](../../../server/README.md#salesman-visit-and-order-history) excludes the originating Visit ID, Visit review, active Holds and internal Order timeline from that colleague’s list and detail. Payment Correction records, original mistaken amounts, ledger notes and private reasons remain hidden from Salesmen. An archived Shop retains its historical name without a live Shop link.

**Recorded in:** `CONTEXT.md`, `PRODUCT.md`, `FND-01`, `FND-03`–`FND-04`, `ADM-06`–`ADM-08`, `SAL-01`, `SAL-06`–`SAL-07`, implementation status, route traceability, documentation staleness, and risk `PAY-02`.

### DEC-029 — Payment Corrections close at the first Refund

**Status:** Accepted

**Decision:** Before an Order has any Refund, an authorized same-Tenant Admin may correct one identified Payment by entering its corrected effective amount, including zero, with a mandatory reason. The server derives the Tenant, correcting Admin, and time. The original Payment and every Correction remain immutable in history; the most recent Correction supplies that Payment's effective amount without moving money or rewriting the Payment. A corrected amount must be non-negative and cannot make cumulative effective Payments exceed the Order total. Salesmen cannot create Payment Corrections.

The first Refund recorded against the Order permanently closes Payment Correction in v1, including for Admin. This boundary applies even if the proposed post-Refund correction would appear arithmetically safe. Refunds themselves cannot be corrected, voided, deleted, or reversed in v1.

**Why:** One pre-Refund corrected-amount command handles ordinary data-entry mistakes without deleting financial history. Allowing later correction introduces over-refunded balances, compensating entries, Refund reversals, chargebacks, and Retailer/business settlement states. Those cases add disproportionate complexity before real usage proves their value.

**Consequence:** Recalculate effective paid amount, outstanding amount, Payment Status, and—on a Cancelled Order before its first Refund—the refundable balance and Refund Status after each Correction. Correction changes only these financial projections: it cannot change submitted Order contents/provenance, cancellation, fulfilment, Holds, or the post-cancellation new-Payment lock. The server serializes Correction, Payment, and first-Refund commands so a Correction and Refund cannot both pass a stale eligibility check. The Admin UI exposes Correct Payment only while `refundCount = 0`, requires corrected amount plus reason, and shows original/effective amounts and immutable actor/time/reason history. Post-Refund correction and settlement exceptions are explicitly deferred to [`FUT-08`](../../future-enhancements.md#fut-08--post-refund-financial-correction-discovery).

> **Existing implementation gap:** The current Payment table has no recording User or Correction history, and the server exposes only Payment creation/mark-paid behavior. It cannot correct an amount while preserving the original or atomically serialize a Correction against the first Refund.

**Recorded in:** `CONTEXT.md`, `PRODUCT.md`, `FND-01`, `FND-03`, `ADM-06`–`ADM-08`, `docs/future-enhancements.md`, implementation status, documentation staleness, and risk `PAY-02`.

### DEC-030 — Retailer sees a minimal Refund summary without a new notification workflow

**Status:** Accepted

**Decision:** On a Cancelled Order, the secure Retailer Order Status Link shows only Refund Status, cumulative refunded amount, remaining amount due back, and the latest update time. It exposes no recording User, method, internal notes, Payment/Correction history, or audit data, and it offers no Refund, acknowledgement, or confirmation action.

Recording a Refund does not trigger a separate SMS, WhatsApp, push, or approval workflow in v1. The same Order Status Link reflects the new values when viewed or refreshed; `DEC-033`'s Manual Link Share does not change this no-extra-message default.

**Why:** A small read-only summary gives the Retailer useful repayment transparency without another screen, token, action, notification matrix, delivery dependency, or reconciliation state.

**Consequence:** Add the four public-safe Refund fields to the redacted public Order projection and existing Retailer page. Keep all internal financial history behind authenticated role policies. Richer receipts, acknowledgement, disputes, and event-specific delivery require a future promoted capability rather than expanding the initial Refund command.

> **Existing implementation gap:** The current public response overexposes stored Order fields but has no Refund projection or Retailer page. It must be replaced by the deliberately redacted contract rather than extended by spreading new storage records.

**Recorded in:** `CONTEXT.md`, `PRODUCT.md`, `FND-01`, `FND-03`, `ADM-06`, `RET-01`–`RET-02`, implementation status, route traceability, documentation staleness, and risk `PAY-02`.

### DEC-031 — V1 has exactly one protected Admin per Tenant

**Status:** Accepted

**Decision:** Tenant signup atomically creates exactly one active Admin. “Business owner” is the Admin persona, not a separate Owner role. Every additional User created or invited in v1 is a Salesman. No normal product command may create or invite a second Admin, promote a Salesman to Admin, demote the Admin, deactivate or delete the sole Admin, or transfer the Tenant to another User.

The Admin may create, invite, activate and deactivate Salesmen only. DEC-039 requires a verified, globally unique provider email and recovery through the linked Google or Apple account. Losing access does not authorize another Admin. Emergency recovery, multiple Admins and ownership transfer are deferred to [FUT-09](../../future-enhancements.md#fut-09--multi-admin-and-tenant-ownership-transfer-discovery).

**Why:** This is the smallest authority model that matches the singular business-owner persona, atomic Tenant/Admin signup, Salesman-only invitation behavior, and the existing `maxAdmins: 1` intent. It avoids introducing an Owner hierarchy or equal-Admin conflicts before there is evidence they are needed, and it prevents peer Admins from deactivating each other or leaving the Tenant with no administrator.

**Consequence:** The server derives `salesman` for new members and rejects overposted role fields. Enforce the sole Admin identity in the Tenant's Firestore transaction, including concurrent changes. Show that identity separately as read-only in Team.

**ADM-09 clarification, 17 December 2026.** Team counts a Salesman as active only after verified sign-in and while access is enabled. Enabled direct profiles awaiting first sign-in and unexpired invitations each reserve one seat. Acceptance uses the invitation's existing seat. Deactivation, offboarding, expiry and revocation release it. Reactivation and replacement of an expired link require an available seat. The Admin can edit a Salesman's phone number. Provider email, username and role remain fixed.

Enforce this invariant from the first Tenant created under DEC-038. Tests must cover direct endpoints, role overposting, sole-Admin mutation attempts, concurrent member/status operations, session recovery, and fresh invalid fixtures that attempt zero or multiple active Admins.

> **September audit:** Signup creates an active Admin and invitations are Salesman-only, but direct employee creation still accepts and persists `role: admin` instead of rejecting the privilege field and deriving Salesman. PostgreSQL's `users_one_active_admin_per_tenant_idx` partial unique index now enforces at most one active Admin per Tenant, so a second active-Admin insert reaches a persistence error rather than a deliberate role-policy rejection. The index cannot enforce at least one active Admin; sole-Admin protection still depends on scattered route checks, and secure recovery remains incomplete. The clean baseline imports no prototype rows, so commands and fresh invalid fixtures—not an anomalous-data migration—must prove that zero/multiple active-Admin attempts fail closed.

**Recorded in:** `CONTEXT.md`, `PRODUCT.md`, `FND-01`, `FND-03`–`FND-05`, `ADM-09`, `ADM-14`, implementation status, route traceability, documentation staleness, risk `SEC-04`, and `FUT-09`.

### DEC-032 — V1 produces a non-statutory Order Summary with no tax model

**Status:** Accepted

**Decision:** The initial release produces a printable/shareable **Order Summary**, never an Invoice or Tax Invoice. It is visibly labelled “Not a tax invoice.” It contains the Order reference and submission time, Tenant/business display name, Shop name, immutable item names, quantities, unit selling prices, line subtotals, commercial Order total, and the public-safe fulfilment, Payment, Refund, and cancellation information already allowed on the Order Status Link. The Order reference is not an invoice number or statutory series.

V1 accepts, stores, calculates, and presents no tax rate or tax-specific data. This includes GSTIN, HSN/SAC, UQC, taxable value, place of supply, reverse charge, exemptions, and CGST/SGST/IGST/cess components. Product selling price and the Order total remain commercial values without a represented tax breakdown. Any statutory invoice or tax document is issued outside the app. A complete jurisdiction-specific model is deferred to [`FUT-10`](../../future-enhancements.md#fut-10--statutory-invoicing-and-tax-model-discovery).

**Why:** The product is a field-order capture and tracking tool, not an accounting or tax-filing system. Calling the current projection an Invoice would imply authority and compliance the data cannot support. Official Indian GST guidance describes tax-invoice particulars such as supplier/recipient registration details, financial-year-unique numbering, HSN, place of supply, taxable value, and tax rates/amounts; adopting only a Product `taxRate` field would still be incomplete and misleading. See [CBIC tax-invoice rules](https://cbic-gst.gov.in/gst-invoice-rules.html) and the [GST Portal taxpayer guide](https://tutorial.gst.gov.in/downloads/news/welcome_kit_for_new_taxpyers.pdf).

**Consequence:** Remove `taxRate` from current Product wizard/CRUD schemas, payloads, UI, fixtures, and tests rather than persisting it. Do not add tax columns or computations to Product, Order, or Order Item storage. Rename active “invoice” copy, logs, test descriptions, route documentation, and screens to **Order Summary**; historical documents may retain old wording only when clearly marked stale. Build one redacted Order Summary projection from immutable Order Item snapshots and the separately evolving public-safe statuses. Tests must prove that no tax/invoice field enters v1 contracts and the visible non-statutory label is present.

> **Existing implementation gap:** The client Product form collects `taxRate` and shared Product validation accepts it (`client/src/features/products/Step2Pricing.tsx:102-147`; `packages/shared/src/schemas/product.schemas.ts:13-18`, `:28-38`), but Product persistence and Order calculation ignore it (`server/src/routes/products.routes.ts:99-167`; `server/src/db/schema.ts:104-119`, `:121-178`). Existing UI copy, server logs, and integration-test descriptions also call the public Order response an invoice even though it has no statutory identity or tax model. These are scope residue to remove, not a half-built tax feature.

**Recorded in:** `CONTEXT.md`, `PRODUCT.md`, the minimal v1 data contract, `FND-01`, `FND-03`, `ADM-05`–`ADM-08`, `RET-01`–`RET-02`, implementation status, route traceability, documentation staleness, risk `PROD-01`, and `FUT-10`.

### DEC-033 — Retailer Order Status Links are shared manually in v1

**Status:** Accepted

**Decision:** The server creates an Order Status Link only after it acknowledges Order submission. V1 never sends that link automatically. An authorized User deliberately shares or copies it through the client: the Admin may share any same-Tenant Order, while a Salesman may share only an Order for which they are the immutable Creator. Manual sharing is repeatable and does not expand which Orders a User may read.

Opening a share surface, copying a link, or choosing SMS/WhatsApp does not create a sent, delivered, received, or read fact. V1 stores no Retailer-delivery state or share-attempt audit record and performs no provider call, background retry, automatic reminder, or event-triggered resend. Submission still presumes Retailer acceptance and starts the 24-hour Cancellation Window even if nobody shares the link; sharing never gates, moves, pauses, or restarts Order state.

**Why:** The code already has local sharing patterns for Shop/Product data but no outbound provider, delivery queue, callback, template, or Retailer page. Manual sharing reuses the device's installed communication options and keeps the initial workflow independent of channel credentials and delivery failure states. It also preserves the accepted submission-time Order and cancellation semantics. The explicit trade-off is that a forgotten share leaves the Retailer without public self-service access.

**Consequence:** Add a granular `orders:share` permission with server-enforced Tenant/resource rules; hiding the button is only UX. Return an environment-correct opaque `shareUrl` only in an authorized successful-create or Order-detail projection, never expose the raw public token in generic Order lists, and never let the client nominate another Order/token. The Admin UI and eligible Salesman Order receipt/detail provide Share and Copy actions only after server acknowledgement, with clear failure/cancel feedback and no claim that the Retailer received the link. Public token security, redaction, expiry/revocation, and cancellation behavior remain server-owned. Automatic/provider delivery is deferred to [`FUT-11`](../../future-enhancements.md#fut-11--automatic-retailer-link-delivery-discovery) and stays separate from inbound `CON-01` connectors.

> **Existing implementation gap:** Order creation generates and returns `cancellationToken`, while authenticated list/shop-list responses expose it directly (`server/src/routes/orders.routes.ts:197-210`, `:271-285`, `:412-436`). There is no environment-derived share URL, authorized Order Share/Copy control, or printable Retailer page. React Native `Share.share` already exists on Product and Shop detail (`client/app/(admin)/products/[id].tsx:399-406`; `client/app/(admin)/shops/[id].tsx:494-503`), but those actions do not implement authorized Order sharing. An outbound provider is intentionally absent under `FUT-11`, not a v1 implementation gap.

**Recorded in:** `CONTEXT.md`, `PRODUCT.md`, `FND-01`, `FND-03`–`FND-04`, `ADM-06`, `ADM-08`, `SAL-06`, `RET-01`–`RET-02`, implementation status, route traceability, documentation staleness, risk `ORDER-03`, `docs/phase5-connectors-spec.md`, and `FUT-11`.

### DEC-034 — Embedded Admin web maps are not required for v1

**Status:** Accepted

**Decision:** Embedded interactive Admin maps remain available on native mobile, but they are excluded from v1 desktop/web and end-to-end acceptance. Broader Admin web support remains in scope. On web, Shop and location workflows use search, lists, details, address and coordinate display, location trust and Visit evidence, reference-location proposals through browser current-location capture or address-derived/manual coordinates where the accepted contract permits them, and an external Open in Maps action.

Web must not show a map toggle, location picker, map preview, or tappable placeholder that implies unavailable marker, panning, selection, or address-fill behavior. This presentation boundary does not relax the mandatory Shop Reference Location contract, server-derived location trust, Visit evidence, or automatic-verification policy. Full embedded web-map parity is deferred to [`FUT-12`](../../future-enhancements.md#fut-12--interactive-admin-web-map-discovery) and is not assumed to be required later.

**Why:** The native implementation has a real map, while the generic web fallback is only a coordinate panel that can emit a default/current centre and claims to position a pin or auto-fill an address without displaying a map. Treating that placeholder as web support would create false confidence. A real embedded web map also introduces a provider, licensing, browser keys, privacy exposure, performance work, and accessibility obligations. The non-map alternatives cover the initial Admin workflow without deferring desktop/web administration or weakening location evidence.

**Consequence:** Render platform-appropriate Admin location surfaces. Native mobile may keep the current embedded map; web must omit map-only controls and test no embedded-map behavior in the v1 E2E suite. Web still needs accessible search/list/detail flows, explicit address/coordinate/trust/evidence presentation, supported reference-location proposal paths, and a safe external map link. Server contracts and authorization remain client-independent, reject fabricated/default coordinates, and derive trust exactly as they do for native clients. Reconsider an embedded map only through `FUT-12` after observed need establishes the provider, key/licensing, privacy, performance, accessibility, and browser-test model.

> **Existing implementation gap:** The generic web `ShopMapCanvas` is explicitly a placeholder but renders as a tappable map substitute, emits its centre, and claims “Tap map preview to position pin & auto-fill address” (`client/src/features/shops/components/ShopMapCanvas.tsx:30-79`). The Shop list always renders a Grid/Map toggle (`client/app/(admin)/shops/index.tsx:168-212`), Shop capture exposes an expandable map preview and picker (`client/src/features/shops/Step2ShopLocation.tsx:531-574`), and Shop detail renders the same placeholder even though it already has a functional external Maps action (`client/app/(admin)/shops/[id].tsx:520-530`, `:787-814`). The native-specific canvas contains the real map, markers, and controls (`client/src/features/shops/components/ShopMapCanvas.native.tsx:256-352`). V1 should hide/remove the misleading web-only surfaces, not build web-map parity.

**Native discovery, 22 December 2026.** The [Shop map](../../../client/README.md#explore-shops-by-area) opens from the Admin directory and Salesman Available Shops. The current page sets the initial view. An area search covers all matching Shops in the Tenant that the caller may see and returns at most 50 numbered pins. The list’s alphabetical order and page cursor do not determine the map results. Panning preserves the last result until **Search this area**. Recenter and fit search the resulting view. Selecting a pin and moving between cards preserve the current result set.

Location access is requested only when the User explicitly recenters the discovery map. The [area request](../../../server/README.md#shop-map) carries bounds in the body. It cannot move a Shop pin, change location trust or provide Visit evidence. My Submissions stays list-only. Desktop and web retain the non-map boundary above.

**Recorded in:** `PRODUCT.md`, `FND-01`, `ADM-04`, `ADM-10`, `ADM-13`–`ADM-14`, implementation status, route traceability, documentation staleness, risks `SHOP-06` and `PERF-02`, and `FUT-12`.

### DEC-035 — Neon-hosted PostgreSQL is the v1 primary datastore

**Status:** Superseded by DEC-038 on 17 December 2026. The original decision follows for historical context.

**Decision:** PostgreSQL hosted on Neon is the v1 primary system of record for all Tenant and business data, and Drizzle ORM remains the schema/query layer. Neon is the managed hosting choice for PostgreSQL, not a separate database model. Firebase/Firestore is excluded as the primary domain datastore and as a second authoritative or dual-write store.

Every runtime path that performs an atomic domain command must use a PostgreSQL connection mode that supports the required transaction. The current server uses Drizzle's `node-postgres` adapter; the deployed connection/pooling mode remains environment-specific and must be integration-tested against Neon. A one-shot query transport that cannot provide the required multi-statement transaction may serve suitable reads, but not Visit, Order, Payment, Refund, cancellation, or other commands whose invariants span records.

**Why:** The accepted model is relational and transaction-heavy: Tenant isolation, exactly one protected Admin, immutable Order snapshots, composable Holds, append-only Payments/Refunds, serialized lifecycle races, and at most one active Visit Session per Shop all benefit from foreign keys, constraints, row locking, and atomic multi-record updates. PostgreSQL expresses and tests those invariants directly. Firestore's document model would require denormalized projections and more application-managed coordination without removing the need for separate media cleanup or retention orchestration.

**Consequence:** The decision required the MySQL prototype engine path to be replaced before further domain persistence: port the Drizzle schema/dialect and connection, translate types/indexes/constraints deliberately, establish one reviewed and committed PostgreSQL migration chain, move local/CI database tests to PostgreSQL, and add a Neon integration smoke path. Any prototype data explicitly retained would require reconciliation rather than silent loss; `DEC-037` later determined that v1 retains/imports none and leaves old databases isolated. Production uses generated/reviewed migrations rather than `drizzle-kit push`.

Database selection does not implement `DEC-036` by itself. PostgreSQL is not treated as having a generic per-row business TTL: expiring records use explicit eligibility metadata such as `purgeAfter` and an idempotent application-controlled purge workflow capable of coordinating database redaction/deletion, token revocation, object-storage deletion, legal holds, retries, and audit receipts. A database scheduler may trigger simple work but is not the sole cross-resource erasure mechanism.

> **Historical implementation gap — 31 August 2026:** The server imported `drizzle-orm/mysql2` and `mysql2`, defined the schema with `mysqlTable`/`mysqlEnum`, configured Drizzle with the MySQL dialect and individual `DB_*` settings, contained a MySQL-specific ad-hoc migrator and trigger installer, and ran CI against MySQL 8.4 with `drizzle-kit push`. The local Drizzle SQL/snapshot/journal directory was ignored by Git, so a fresh clone received no migration history. This records the decision-time evidence; it is not the current implementation state.

> **Implementation update — 3 September 2026:** The engine port is complete. Runtime uses `pg` with `drizzle-orm/node-postgres`; deployed runtime work uses pooled `DATABASE_URL`, while production migration commands require a direct `MIGRATION_DATABASE_URL` and reject Neon pooler hosts. MySQL setup code and the direct dependency are gone. The tracked `server/drizzle/0000_postgresql_baseline.sql` plus snapshot/journal pass Drizzle check, fresh application, and clean reapplication. PostgreSQL 17 CI validates the history and applies committed migrations through the compiled runner, the integration suite passes 151/151, and the guarded seed succeeds on a disposable local database. `DEC-037` now closes prototype-data disposition and clean-baseline timing. `FND-02` remains open for the accepted v1 schema, Neon smoke/deployment, centralized SQLSTATE mapping, transaction/concurrency hardening, deterministic local test setup/app-listener separation, and graceful shutdown.

**Recorded in:** [`ADR 0003`](../../adr/0003-postgresql-on-neon.md), `PRODUCT.md`, `FND-01`–`FND-02`, implementation status, route traceability, documentation staleness, the minimal v1 data contract rollout, risk `DATA-04`, and the future-scope boundary.

### DEC-036 — V1 uses governed retention, pseudonymization, and delayed Tenant erasure

**Status:** Accepted

**Decision:** While a Tenant is active, retain its Orders, Payments, Refunds, and the minimal append-only audit history required to explain their actors, lifecycle, and amounts. “Minimal audit” means opaque record/actor references, event type and outcome, server time, required reason, policy/version context, and purge receipts—not a reason to retain raw evidence or former-User contact details indefinitely. Notification rows are operational projections rather than audit records; they may be compacted under a documented bounded operational schedule and are erased with the Tenant.

**ADM-02 operating schedule.** [Inbox cleanup](../../../server/README.md#notification-inbox) removes up to 100 notices per pass once 90 days have elapsed since the first read. Each API process checks hourly and drains a backlog one batch per minute. Unread notices remain until acknowledged or the Tenant is erased. Cleanup leaves the source audit unchanged.

Raw Visit photos and precise GPS evidence become purge-eligible one year after final review resolution. An automatically accepted Visit resolves at that acceptance; an Admin-reviewed Visit Attempt resolves at the final approve/reject decision. An open review, dispute, or explicit legal hold blocks purge without silently changing the original eligibility date. After eligible evidence is removed, retain only a non-reconstructive summary needed to explain the Visit outcome: evidence types/presence, verification result and failure codes, acceptance method, review actor/time/reason, and stable record relationships—not the photo object, exact readings, or device/fix metadata that can reconstruct precise location.

Temporary Salesman deactivation remains reversible and immediately denies authenticated access. Permanent offboarding is a separate terminal Admin action: it revokes sessions, refresh credentials, invitations, and access immediately, then irreversibly replaces name, email, phone, and other personal identity fields with non-identifying values while preserving the opaque User ID, former role, and factual provenance. The sole Admin cannot be permanently offboarded while the Tenant remains active; that account follows the Tenant-closure path.

A Tenant closure request moves the Tenant into a restricted 30-day grace period: new business activity and public Order links stop, Salesman access is revoked, and the sole Admin may only cancel the closure or complete closure-related steps. If closure is not cancelled, the server makes it final after 30 days, revokes remaining access and tokens, pseudonymizes User identities, and erases all eligible Tenant data across the database and object storage. A record may survive only when an applicable legal requirement is explicitly recorded with its category, basis, restricted access, and retention end/review date; it is sealed outside normal product/API access and becomes purge-eligible when that requirement ends. The system does not invent a blanket legal hold.

Purge eligibility and holds are server-derived and explicit. An idempotent application worker claims bounded work, rechecks review/dispute/legal-hold state at execution, coordinates database redaction/deletion, public-token revocation, object deletion, retries partial failure safely, and writes a minimal receipt containing no removed evidence. Broad foreign-key cascades, direct client delete calls, or a database TTL are not the governing mechanism. Backup/PITR copies are not edited in place: they age out under a bounded deployment schedule documented before production, and any restore must reapply completed purge/tombstone records before serving data. V1 has no record-by-record self-service deletion, privacy centre, or Tenant-configurable retention settings.

**Why:** Active businesses need reliable commercial and financial history, but retaining identifiable people, raw photos, and precise movement evidence forever adds privacy and breach impact after their operational value has ended. One year after a Visit's final resolution supplies a simple evidence window, while review/dispute/legal holds prevent destroying material that is still needed. Immediate access revocation separates security from slower data minimization, and pseudonymous actor references preserve accountable history. A 30-day Tenant grace period protects against accidental closure without turning erasure into an indefinite soft delete.

**Consequence:** Implement one Retention and Erasure Module rather than scattering deletes across routes. The Firestore model needs terminal-offboarding and Tenant-closure states plus server-owned review-resolution, `purgeAfter`, hold, sealing, worker-claim/result, and minimal-receipt metadata. User/session authorization must fail immediately after deactivation, permanent offboarding, or the relevant closure boundary regardless of client state. Media storage must support object deletion and retry-safe receipts. Normal Shop/Product archive behavior never invokes this path, and normal business commands never hard-delete retained Orders, Payments, Refunds, or audit provenance. Deployment runbooks must publish and test the backup/PITR age-out schedule and restore-time purge replay.

> **September audit:** The PostgreSQL port replaced the former broad cascade policy with restrictive business foreign keys, but current Shop and Product routes still expose hard-delete commands and there is no accepted archive/restore or governed erasure workflow (`server/src/routes/shops.routes.ts`; `server/src/routes/products.routes.ts`; `server/src/db/schema.ts`). Visit evidence stores only a photo URL and has no object-lifecycle coordination. No schema or service represents final-review retention eligibility, dispute/legal holds, permanent offboarding/pseudonymization, Tenant closure/grace/sealing, purge claims/receipts, or restore-time tombstone replay. Sessions are also not comprehensively revocable, and no bounded backup age-out schedule is documented.

**Recorded in:** [`ADR 0004`](../../adr/0004-governed-retention-and-erasure.md), `PRODUCT.md`, `FND-01`, `FND-02`, `FND-05`–`FND-06`, `FND-08`, `ADM-01`, `ADM-09`, `ADM-12`, `ADM-14`, `REL-01`, implementation status, documentation staleness, the minimal v1 privacy contract, risk `DATA-05`, and the future-scope boundary.

### DEC-037 — V1 starts from a clean PostgreSQL baseline without prototype-data import

**Status:** Superseded by DEC-038 on 17 December 2026. The original decision follows for historical context.

**Decision:** MySQL and local PostgreSQL prototype datasets are non-authoritative and are not imported into v1. Existing prototype databases are isolated and are not deleted automatically; cleanup requires a separate explicitly authorized operational action.

Before the first durable shared or production-like PostgreSQL database applies migrations, rebuild the current prototype `0000` migration into one reviewed baseline representing the accepted v1 schema and validate it from empty with fresh fixtures. A database becomes durable when it is shared or expected to preserve data across resets. From that point onward, every applied migration is immutable and all schema changes are forward-only committed migrations. Reset/seed operations remain limited to explicitly marked disposable local/test databases with destructive guards.

**Why:** The user requested a clean migration history before production work, and no prototype dataset has been declared a business system of record. Importing fields and states that the accepted v1 contract removes would add risky conversion code without preserving committed data. Keeping old databases untouched avoids an irreversible deletion while allowing v1 to start from its actual contract.

**Consequence:** Remove prototype export/import, reconciliation, rollback, and upgrade tests from the v1 delivery path. `FND-02` must freeze the clean schema baseline before any durable deployment, and `REL-01` must record that freeze boundary. A later request to import prototype data is a separate migration project and may not rewrite an already applied migration.

**Recorded in:** [`ADR 0005`](../../adr/0005-clean-v1-migration-baseline.md), the [final implementation plan](./final-implementation-plan.md), `PRODUCT.md`, the minimal v1 data contract rollout, `FND-01`–`FND-02`, `ADM-14`, `REL-01`, implementation status, risks, and documentation staleness.

### DEC-038 — Cloud Firestore is the only database

**Accepted 17 December 2026.** The product owner selected Firebase for React Native. [ADR 0006](../../adr/0006-firestore-and-provider-auth.md) replaces DEC-035 and the SQL migration policy in DEC-037. Start from fresh documents, keep prototype data isolated and never introduce a second store or compatibility path.

Use the Firebase SDK for authorized, bounded reads and Admin SDK transactions on the server for business commands. Require live permission checks and deny client writes. Cache scoped read results and prefetch likely next views, with invalidation on acknowledged writes and private-state clearing at logout or account change. DEC-010 still requires connectivity. The Firestore emulator runs the database and rules suite locally and in CI at FND-02. Validate deployed rules, indexes and hosted operation at REL-01.

### DEC-039 — Better Auth manages Google and Apple sign-in

**Accepted 17 December 2026.** Use Better Auth with its Expo integration, Google and Apple providers and a Firestore adapter for the mobile apps and supported Admin web flows. Recovery goes through the linked provider. Remove the app password, custom reset and independent refresh-token flows. Retain one globally unique verified email per User, one Tenant and the protected sole Admin under DEC-001 and DEC-031. Authenticate the provider account before binding an invitation to its intended recipient. Never grant access from a client-supplied email or role.

The server may issue a Firebase custom token only to a live Better Auth session with active membership. Check that session's current validity, User, Tenant and access state for reads, including after logout, expiry, deactivation and closure. A Firebase token never confers independent membership or command authority. Test both paths under FND-04 and FND-05.

**SAL-02.** After identity verification, route the invited Salesman to `/field`. The field and Admin navigators each require their own permission before mounting. A denied link offers the signed-in User a route home. Both roles can read their own inbox, with links only to available, permitted screens. A connection failure during identity verification hides private screens and allows retry with the same credentials. An expired or revoked session clears private data and requires sign-in again.

### DEC-040 — PostHog provides analytics and crash reports

**Superseded on 17 December 2026 by [DEC-044](#dec-044--umami-reporting).** The original decision and ADM-13 evidence below describe the earlier build.

**Accepted 17 December 2026.** Track a small allowlist of product events, outcomes and sanitized crash diagnostics. Exclude PII, commercial records, free text, credentials, raw URLs, tokens, photos, GPS and signed documents. Keep session replay off. Test actual outbound payloads and identity reset. A reporting failure cannot block a business action. Define the contract at FND-03, integrate during ADM-13, check the Salesman flow at SAL-09 and verify controlled hosted events and crash symbolication at REL-01.

**Historical ADM-13 build.** Uncaught errors and render failures used the `app` component of `app_error`. PostHog reporting filtered diagnostic fields after SDK enrichment and before queueing. The Android handler applied its own filter and generated a fresh ID per crash. Automatic interaction tracking, device profiles, GeoIP enrichment and replay were disabled.

### DEC-041 — Shop owners can optionally sign with Documenso

**Accepted 17 December 2026.** This supersedes DEC-013 for optional Documenso signing only. DEC-012 still grants presumed acceptance on acknowledged submission. Only an Admin for the Tenant or the Salesman Creator may initiate signing. An explicit request creates a separate manually shared signing link bound to the immutable, public-safe Order Summary. Collect a recipient email only for that action. Do not add it to Shop registration or trigger automatic delivery.

Submitting an Order never creates a signing request. Any later signing request uses its own submission ID and operates independently of the tracking link. No signature is required for an in-person or phone Order. Signing, declining, expiry, outage or no request has no effect on acceptance, cancellation timing, fulfilment, Holds, Visits, Payments or Refunds. Use authenticated provider results to show status. Limit metadata and provider access, exclude signing secrets from public responses and telemetry, and apply DEC-036 to linked data. The server owns requests and duplicate protection at ADM-06. Order detail exposes the optional action at ADM-08 and SAL-06. Verify hosted signing at REL-01.

### DEC-042 — Preserve unfinished work for later online submission

**Accepted 17 December 2026.** Keep DEC-010’s online acknowledgement requirement. Use stable resource IDs, server revisions and a submission ID reused for retries of the same intent. Separate private drafts, cached reads and server receipts. A cached view or draft never proves a write succeeded.

Use the Firebase JavaScript SDK on Expo React Native and web with a bounded TanStack Query cache and prefetch scoped to the active User and Tenant. Keep the minimal mobile draft store independent of Firestore persistence. Assume no native background sync. On mobile, restore an unfinished Order’s Product IDs and quantities from app-private storage only for the same authorized account. Keep secrets, contact details, prices, photos, GPS and payment data out of drafts. Clear drafts on discard, acknowledgement, account change or sign-out. Revalidate current permissions, availability and prices before explicit submission. Resolve any uncertain prior outcome by submission ID before retrying.

Offline queues, automatic replay, media sync and conflict resolution remain with FUT-01. The app never grants direct client writes to obtain offline behavior.

### DEC-043 — Private Visit photo storage

**Accepted 17 December 2026.** Keep Cloud Firestore as the sole database, including photo ownership, lifecycle and Visit linkage. Store the JPEG bytes in one private, never-versioned S3-compatible bucket behind the server. This separates the evidence files from the business records and allows the server to verify permanent deletion. The Firebase project remains on Spark. No hosted bucket or paid plan is committed.

Only the visiting Salesman and the same-Tenant Admin may retrieve an attached photo through the authenticated API. Clients receive a media receipt, never bucket credentials, a public object URL or another device's file URI. Unattached uploads expire 24 hours after reservation and the server retries cleanup. Attachment removes this deadline. Under DEC-036, attached evidence becomes eligible for purge one calendar year after final resolution unless review, dispute or a legal hold blocks it. FND-08 owns scheduling and coordination. REL-01 verifies [hosted storage controls](../../../server/README.md#private-visit-photos) before real evidence is collected.

### DEC-044 — Umami reporting

**Accepted 17 December 2026.** The owner selected Umami Cloud to replace PostHog. The Sales App website uses `bmstudio-sales-app.web.app` on the free Hobby plan in the default US region. Configuration stays private on the server. Both the [release client](../../../client/README.md#umami-reporting) and [API relay](../../../server/README.md#umami-reporting) require explicit enablement. Development, demo projects, emulators and ordinary CI keep reporting off.

Only allowlisted outcomes and diagnostics can pass both checks. The client rotates its random reporting identifier when private state clears. The relay omits client credentials, IP and referrer. No raw messages, stacks, URLs, business contents, personal details, locations, images or session replay. Reporting never blocks a workflow and failures are not queued for replay.

JavaScript errors carry classification, platform, release and up to 24 numeric bundle positions. Match positions locally with private source maps for the exact build. On Android API 30 and later the next enabled launch of the same release may report `REASON_CRASH` and `REASON_CRASH_NATIVE` from OS exit history. No trace, dump or OS description is collected. Earlier Android versions and iOS have JavaScript reporting only. Missing OS history and process termination can cause missed reports. A fatal JavaScript failure may produce both an error and a process exit.

## Product-decision status

The decisions through `DEC-044` define the current v1 scope. No additional User decision is blocking the implementation sequence.

Non-major v1 details follow the smallest safe workflow by default. A more capable alternative is added to `docs/future-enhancements.md` when it introduces meaningful extra state, permissions, integrations, or exception handling; it is not brought back to the User as a design question unless it changes the core product or release boundary.

## ADR policy

An ADR will be added only when a resolved choice is hard to reverse, surprising without context, and represents a genuine trade-off. Ordinary domain rules remain here and in `CONTEXT.md` rather than generating an ADR for every answer.
