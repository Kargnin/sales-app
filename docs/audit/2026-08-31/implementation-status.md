# Implementation status

## Current status — 21 December 2026

**SAL-05 passed local checks and awaits CI.** The next numbered task after acceptance is [SAL-06](./admin-first-backlog.md#sal-06--build-salesman-order-creation-and-visit-linked-ordering).

### SAL-05 — Salesman Visit Sessions

- **Demo.** Follow [Check in and finish a Visit](../../../client/README.md#check-in-and-finish-a-visit). A Salesman starts from an Available Shop on native mobile. The [Visits tab](../../../client/app/%28salesman%29/field/visits.tsx) lists unfinished work. **Finish without Order** opens a receipt. A [Visit notification](../../../client/app/notifications.tsx) opens the current outcome. SAL-06 adds Salesman Order creation during a Visit.
- **Evidence.** The camera accepts a new photo. The app requests two high-accuracy fixes at least three seconds apart within a 30-second window. It freezes capture time before upload. Missing or insufficient evidence leads to review after submission. Only an on-time finish with all required evidence can qualify for automatic verification.
- **Recovery.** The [session API](../../../server/README.md#salesman-visit-recovery) enforces one current visitor per Shop. Colleagues can see the visitor’s display name and expiry only. The client checks the server before an explicit retry of an uncertain command. A late finish after expiry or force-close preserves the original end time and leaves any newer Session intact.
- **Independent verification.** Engineering review and 960 tests across 88 suites passed. The totals include 459 Server tests with 31 Security Rules checks, 115 Shared, 381 Client and five Chromium journeys. Workspace typecheck, server build and separate concurrency and cross-Tenant checks passed. The [five browser journeys](../../../server/src/__tests__/admin.browser.ts) used synthetic provider exchanges.
- **Browser.** The original test rejected all Visit requests from a Salesman, including the new badge read. The corrected test requires each badge request to identify the signed-in Salesman and continues to reject Admin traffic. Eleven reads matched entry, navigation and recovery in the instrumented test. No extra polling appeared. Separate Client tests emitted nonblocking React `act` warnings in Catalog and Order screens.
- **Android recovery.** A Pixel 7 API 34 emulator used demo identities, local Firebase and S3Mock with reporting off. Denying camera and GPS led to explicit review. After a lost check-in response and a failed receipt lookup, the retry found the one stored Session. A colleague saw the visitor and received HTTP 409 on a competing start. The Visits badge reopened the Session after a cold launch. Following an Admin force-close, a late finish lost its response. A read alone confirmed **Needs review** with the original end time. The closure notification reopened that same late receipt.
- **Android evidence.** At a second, trusted test Shop, the emulator camera produced an 8,437-byte JPEG. Retrying a failed upload reused its ID. Two simulated precise fixes reported 5 m accuracy, 7,514 ms apart. Their ages at capture were 7,525 ms and 11 ms, independent of the subsequent upload delay. A double tap sent one start request. A failed refresh blocked finishing until retry. The server confirmed **GPS verified** after completion. The emulator reported `not_mocked` even for simulated coordinates. In a separate synthetic API fixture with the mock flag set, the app showed **Mock location detected** and **Needs review**. Test the signal on physical hardware.
- **Server and release checks.** The [field tests](../../../server/src/__tests__/field-visits.test.ts) cover linked Orders and Visit Review Holds at the API. [Capture](../../../client/src/__tests__/features/VisitCapture.test.tsx) and [router](../../../client/src/__tests__/features/FieldVisits.test.tsx) tests cover failed permissions, slow uploads, duplicate taps, lost receipts, expiry and account changes. Two [Visit indexes](../../../firestore.indexes.json) support unfinished Sessions with and without a Shop filter. Verify hosted readiness, physical GPS and camera behavior, and real service access before release.

### Loading and error checks

- Client, Server and Shared passed [CI at `d44bf77`](https://github.com/Kargnin/sales-app/actions/runs/50006817881). All 920 tests ran across 85 suites, with one nonblocking React `act` warning in SigningCard. The [maintenance report](./loading-and-error-states.md) records the Android emulator walkthrough and 28 additional browser scenarios.

### SAL-04 — Salesman Shop registration

- Client, Server and Shared passed [CI at `e4cfb4b`](https://github.com/Kargnin/sales-app/actions/runs/50001150662), including five required Chromium journeys.
- **Demo.** Start at **Shops** and follow [Register and correct a Shop](../../../client/README.md#register-and-correct-a-shop). The [Salesman route](../../../client/app/field/shops/new.tsx) uses the shared form and requires a name, phone and reference location. Acknowledged registrations start pending. After rejection, saving corrections preserves the Shop and reason until the Salesman explicitly chooses **Resubmit shop**.
- **Interrupted requests.** While submission is pending, the [exit guard](../../../client/src/components/shared/wizard-exit-guard.tsx) blocks Android Back and route removal. If the response is lost, the form retains the original values and submission ID for an explicit retry. Leaving requires confirmation. Check **My Submissions** before registering again after leaving or restarting the app. A session expiry clears the private form.
- **Independent verification.** Engineering review and 884 tests in 85 suites passed without skips, including 452 Server, 113 Shared, 314 Client and five Chromium tests. The full Client rerun included the final keyboard change. Typecheck, server build, storage, compiled startup and shutdown, and Android export passed. A focused Android-mode rerun passed 35 tests, including [Back and session expiry](../../../client/src/__tests__/features/shops/FieldShopDetail.test.tsx). A client run logged a nonblocking React `act` warning in SigningCard.
- **Browser.** The [fifth required journey](../../../server/src/__tests__/admin.browser.ts) rejected an incomplete pin, committed a registration and dropped the response. Retry returned the same pending Shop. Admin rejection, Salesman correction, resubmission and approval produced five review events for that Shop. The test followed the approval notice and verified that the Salesman could not open Admin review. The browser used disposable accounts and simulated provider exchanges. Any reporting request from the demo app fails the suite.
- **Android emulator.** On a Pixel 7 API 34 emulator the phone keyboard left **Continue** reachable. The keyboard stayed open on the next step. Android Back revealed all map controls. After permission denial, a high-accuracy request returned a simulated precise fix with 5 m reported accuracy. A dropped HTTP 201 response and **Stay here** led to a retry with the same ID. Android Back during the delayed retry left the form open. The API stored one pending, untrusted Shop, hidden from a colleague. Rejection, correction, explicit resubmission and approval advanced the same Shop from version 1 to 5. The original unread rejection notice opened the now-approved Shop. Both Salesmen could see it, and its location remained untrusted.
- **Address correction.** The keyboard originally obscured the address and Save button. With [Android keyboard handling](../../../client/src/features/shops/edit-shop-form.tsx), focusing the address brought it into view. Swiping to **Save changes** with the keyboard open saved the update with HTTP 200. The [regression test](../../../client/src/__tests__/features/WizardShopFlow.test.tsx) checks keyboard space and the saved address.
- **Remaining checks.** Physical GPS accuracy, installed contact handlers, TalkBack, release Maps configuration and real provider sign-in remain open.

### Umami reporting

- Client, Server and Shared passed [CI at `2869676`](https://github.com/Kargnin/sales-app/actions/runs/49997939193). Reporting stayed off in the CI builds.
- **Configured.** The owner’s Sales App website uses `bmstudio-sales-app.web.app` on Umami Cloud Hobby in the default US region. The [client](../../../client/README.md#umami-reporting) and [server relay](../../../server/README.md#umami-reporting) require explicit enablement. The website identifier stays in private server configuration.
- **Scope.** Sign-in, Shop review and Order submission send allowlisted outcomes. JavaScript errors carry release tags and numeric positions. Android API 30+ may report runtime and native crash categories on the next enabled launch of the same release. Earlier Android versions and iOS have JavaScript reporting only.
- **Independent checks.** Engineering review and all 875 tests in 85 suites passed, including 452 Server, 113 Shared, 306 Client and four Chromium tests. A clean install, typecheck, server build, compiled startup and shutdown, storage and Android and web exports passed. Android debug compilation and both [exit history tests](../../../client/modules/exit-history/android/src/test/java/sales/telemetry/ExitHistoryTest.kt) passed separately with synthetic exit records. A client run emitted a nonblocking React `act` warning in SigningCard.
- **Privacy and failure handling.** The [relay](../../../server/src/routes/telemetry.routes.ts) passed probes for 16 event and outcome combinations and five error categories. In a separate browser run the local API forwarded six reports to an intercepted endpoint when enabled and none in demo or disabled mode. The captured payloads excluded test contact details, amounts, GPS, URLs, credentials and client network identifiers. Signing out rotated the session salt. A delayed response did not block a Shop decision or sign-out.
- **Remaining checks.** No reports went to live Umami. Earlier Admin results predate [DEC-044](./decision-log.md#dec-044--umami-reporting). Hosted delivery, recovery from an actual Android crash and symbolication with private source maps remain at REL-01.

### SAL-03 — Available Shops and My Submissions

- Client, Server and Shared passed [CI at `9e637f0`](https://github.com/Kargnin/sales-app/actions/runs/49995755618).
- **Demo.** Start at [Shops](../../../client/app/%28salesman%29/field/index.tsx). Search **Available Shops** for an approved Shop registered by a colleague. Filter **My Submissions** by **Rejected**. Open a Shop decision from the inbox and check its [current details](../../../client/app/field/shops/%5BshopId%5D.tsx). SAL-04 added registration, correction and explicit resubmission.
- **Access and caching.** The two lists have separate caches scoped to the Tenant and User. After a failed refresh, saved rows remain visible without contact actions. Retry restores actions for current approved Shops. Access denial removes the affected cached data. The native map shares the current Available Shops page with the list.
- **Verification.** Independent review and all 868 tests in 85 suites passed locally. Typecheck, server build, storage, compiled startup and shutdown, and both Android and web exports passed. The four [Chromium journeys](../../../server/README.md#admin-browser-acceptance) used disposable accounts with simulated provider exchanges. The [list](../../../client/src/__tests__/features/shops/FieldShops.test.tsx) and [detail](../../../client/src/__tests__/features/shops/FieldShopDetail.test.tsx) tests cover stale responses, cross-account denial, map switching and inbox navigation. The contact checks intercepted links without placing a call or sending a message.
- **Android follow-up at SAL-04.** A signed emulator build showed real map tiles and ten page markers. Selecting a marker highlighted the matching row. Opening a colleague’s approved Shop and pressing Android Back returned to the map. QA verified descending sort, pagination, uppercase prefix search, retry after HTTP 503 and HTTP 404 for a colleague’s pending Shop. [Contact actions](../../../client/README.md#salesman-shop-checks) had labeled 61 dp targets. External handlers were simulated. Physical device performance and release Maps configuration remain unverified.

### SAL-02 — Guarded Salesman shell

- Client, Server and Shared passed [CI at `f3d0220`](https://github.com/Kargnin/sales-app/actions/runs/49994006474).
- **Demo.** Run the [local Chromium journeys](../../../server/README.md#admin-browser-acceptance) with fresh emulators. The invited Salesman joins through a controlled Google exchange and lands at `/field`, now the Shops tab. Open the bell to see a Shop approval. Interrupt **Mark as read**, check that the count stays at one, then retry. Open [Me](../../../client/app/%28salesman%29/field/me.tsx) from the avatar and confirm sign-out.
- **Access.** The [router tests](../../../client/src/__tests__/features/SessionFlow.test.tsx) cover both directions of cross-role denial. The [browser test](../../../server/src/__tests__/admin.browser.ts) verifies blocked Admin links, failed identity verification, recovery without a new sign-in and session loss after deactivation. The [inbox tests](../../../client/src/__tests__/features/Notifications.test.tsx) distinguish unavailable counts, denied data, empty activity and expired sessions.
- **Navigation.** The original Activity tab previewed the three newest updates. The bell still opens the Salesman inbox without exposing Admin actions. The shared [Shop grid](../../../client/src/features/shops/ShopGridView.tsx) receives layout and actions from the caller. Shops and Products share [name sorting](../../../client/src/components/shared/FilterToolbar.tsx). SAL-03 introduced Shops as the first field tab. SAL-05 added the Visits tab. Salesman Order entry follows in SAL-06. SAL-08 covers typed field links, metrics and full account settings.
- **Verification.** Independent review and all 855 tests in 83 suites passed locally, including 445 Server, 112 Shared, 295 Client and three Chromium tests. Workspace typecheck, server build, compiled startup and shutdown, Docker storage and Android export passed. A parallel client run logged a nonblocking React `act` warning in SigningCard.
- **Browser and device checks.** All three Chromium journeys passed twice. Activity and Me fit at 360 × 740. The invited Salesman could not open Dashboard, Team, Shop approvals or Visit history. The browser used controlled provider exchanges and local emulators. SAL-04 verified the field screens on the Android emulator. Physical Android daylight and TalkBack checks remain at SAL-09. Real provider redirects and hosted sessions remain at REL-01.

### SAL-01 — Salesman access and provenance

- Client, Server and Shared passed [CI at `3bbbec3`](https://github.com/Kargnin/sales-app/actions/runs/49992431085).
- **Shops.** Follow the [API demo](../../../server/README.md#salesman-access-demo) for Available Shops and My Submissions. Only the registrant sees the current rejection reason through My Submissions. Admin review keeps the historical reasons.
- **Visits and Orders.** A colleague can visit an approved Shop and place an Order. In-person field Orders complete that Salesman's matching Visit. Phone Orders and manually entered Admin Orders stand alone. Registrant, visitor and Creator remain separate after deactivation.
- **Refunds.** The Due, Partially Refunded and Refunded filters find paid Cancelled Orders across Creators in the same Tenant, including after Shop archival. Ordinary Salesman Order history remains personal. Refund access grants no signing, sharing or Admin controls.
- **Verification.** Independent engineering review, workspace typecheck, server build and compiled startup and shutdown passed. All 851 tests in 83 suites passed locally, including 445 Server, 112 Shared and 292 Client tests and both [Chromium journeys](./admin-acceptance.md#final-local-results). The required [emulator tests](../../../server/src/__tests__/salesman-access.test.ts) verify cross-Tenant denial, Refund access across Creators and the effects of deactivation and archival.
- **Remaining checks.** SAL-01 changes the API and shared contracts only. Salesman device checks remain at SAL-09. The queries reuse the [existing indexes](../../../firestore.indexes.json). Verify hosted rules, indexes and provider sessions at REL-01.

### ADM-14 — Admin acceptance

- Client, Server and Shared passed [CI at `80b060c`](https://github.com/Kargnin/sales-app/actions/runs/49990594125), including both required Chromium journeys.
- **Verification.** Independent engineering review and all 847 local tests in 82 suites passed without skips. The [acceptance matrix](./admin-acceptance.md) records 442 Server tests, 111 Shared tests, 292 Client tests and two Chromium journeys. Both journeys passed again with an isolated home directory and the CI install procedure.
- **Browser coverage.** The [browser runner](../../../server/README.md#admin-browser-acceptance) exercises the exported Expo app against Express, Better Auth and Firebase emulators. The Google journey covered a phone Order through correction and refund. The Apple journey covered invitation, approvals, Visit review, deactivation and expiry. Both used controlled provider exchanges and disposable records.
- **Visit evidence.** On a release build running on an Android emulator, process memory growth over 36 previews fell from 240.92 MiB to 16.23 MiB. The [separate privacy retest](./admin-responsive-verification.md#visit-photo-access-and-cleanup) used fresh random image keys, verified cancellation and HTTP 401 and 403 handling, and measured 1.96 MiB growth over 12 opens.
- **Release boundaries.** At ADM-14, the Salesman route explained the Admin restriction and provided sign-out. SAL-02 added the guarded field shell. Order Status link copy and share are available only in the demo emulator setup until RET-02. Physical devices, real providers, production storage and hosted operations still need verification. Rate limits apply per API process. See [remaining checks](./admin-acceptance.md#remaining-checks).

### ADM-13 — Admin layout, performance and diagnostics

- Client, Server and Shared passed [CI at `bd8f389`](https://github.com/Kargnin/sales-app/actions/runs/49987145530).
- **Layout.** The [layout checks](./admin-responsive-verification.md) cover scaled phone text, tablet columns and persistent desktop navigation. The Dashboard greets the signed-in Admin, amounts use Indian digit grouping and Android keyboard tests cover Shop and Order entry. Web Shop workflows use the list and detail screens without an embedded map.
- **Android emulator.** A 360 dp screen at 130% text kept Dashboard tabs and keyboard actions usable. With 1,000 Products and 1,001 Shops, cached Catalog and detail screens opened faster. Switching accounts cleared the old draft and blocked the first Tenant’s Product. The original debug run showed stutter and elevated memory after repeated JPEG previews. ADM-14 retested the updated viewer on a release build. See the [timings and process memory samples](./admin-responsive-verification.md#independent-android-verification).
- **Historical diagnostics.** The ADM-13 build used PostHog. Local interception verified JavaScript and Android crash filtering, anonymous identity reset, disabled replay and continued sign-in during a reporting outage. No reports went to PostHog. See [Umami reporting](#umami-reporting) for current verification.
- **Verification.** Engineering review and 834 tests in 80 suites passed without skips. Clean install, typecheck, server build and compiled startup and shutdown, emulator tests, Docker storage and cold Android and web exports passed. After the last Android status bar change, 36 targeted tests passed with a cold cache. React emitted nonblocking `act` warnings for VirtualizedList in the full run and SigningCard in the targeted run.
- **Remaining checks.** Verify outdoor readability, screen-reader speech and sustained performance on physical Android hardware. REL-01 covers Umami delivery and local JavaScript source-map checks. Current iOS coverage is JavaScript only.

### ADM-12 — Profile, settings and business closure

- Client, Server and Shared passed [CI at `894f952`](https://github.com/Kargnin/sales-app/actions/runs/49982703296).
- **Account.** In [Profile & settings](../../../client/app/%28admin%29/more/index.tsx), the Admin can edit or clear the phone number, check the linked provider and session times, and sign out other sessions. Revoking those sessions preserves the current draft. Signing out here clears it and cached business data.
- **Visit timeout.** Each Tenant has [typed settings](../../../server/README.md#profile-sessions-and-tenant-settings). The timeout defaults to 30 minutes and accepts whole minutes from 5 through 30. Only new Visits use a changed value.
- **Closure.** Confirmation ends all sessions and pauses public Order links. During the 30-day grace period, only the original Admin can sign back in for [recovery](../../../client/src/features/settings/closure-recovery.tsx). Cancelling requires a fresh deadline check and confirmation. The app checks membership again before showing private screens. Old sessions stay revoked.
- **Verification.** Independent review and 817 tests in 78 suites passed without skips, including 439 Server, 111 Shared and 267 Client tests. Clean install, typecheck, server build, compiled health and shutdown, Docker storage and fresh Android and web exports passed. Synthetic checks covered denied Firebase reads after token refresh, expiry, lost acknowledgements and [changed accounts during recovery](../../../client/src/__tests__/features/TenantClosure.test.tsx).
- **Android emulator.** With isolated data, QA verified keyboard dismissal, timeout limits and new Visit deadlines, draft preservation, remote sign-out and access denial. During closure, an Orders deep link stayed blocked. After a failed deadline check, retry and cancellation restored access with the draft cleared.
- **Before release.** Deploy and verify the new [sessions index](../../../firestore.indexes.json) on `userId` and `expiresAt` ascending. The hosted index, real provider sign-in on two devices and physical Android verification remain open. Closure used only disposable fixtures. REL-01 still requires owner approval of [retention and recovery procedures](../../../server/retention-erasure.md).

### ADM-11 — Dashboard metrics and navigation

- Client, Server and Shared passed [CI at `edb434d`](https://github.com/Kargnin/sales-app/actions/runs/49980180695).
- **Metrics.** The [Dashboard API](../../../server/README.md#dashboard-metrics) reads four metrics from one snapshot. Order value and accepted Visits cover all time. Active Salesmen and pending Shops are current counts. Held and delivered Orders contribute their value. Cancelled Orders do not. Personal totals use the actual Creator and visiting Salesman. No trend or online presence is inferred.
- **Navigation.** The [Dashboard](../../../client/app/%28admin%29/dashboard.tsx) shows up to three recent Orders and three Visit starts, each list on its own snapshot. Choose a row for details, **View all** for the corresponding list, or **Review shops** for pending approvals. The Order shortcut offers a new Order, draft recovery or a submission check as appropriate.
- **Verification.** Engineering review and 792 tests across 75 suites passed without skips, including 433 Server, 109 Shared and 250 Client tests. Build, typecheck, compiled checks, storage and Android and web exports passed. The [client tests](../../../client/src/__tests__/features/Dashboard.test.tsx) cover empty state, links, retries and access loss. The [emulator tests](../../../server/src/__tests__/dashboard.test.ts) cover Tenant and role boundaries.
- **Android emulator.** A synthetic business showed ₹6,168.50 for Admin and ₹5,541.00 for the Salesman through the API. QA confirmed one active account, one pending Shop and one accepted Visit, draft recovery, working shortcuts, saved views on HTTP 503 and removal of private data on HTTP 403. At 130% text, all data remained legible. The Dashboard tab label originally truncated at 360 dp. ADM-13 verified the corrected layout, INR grouping and personalized greeting. Physical hardware and hosted provider checks remain open.

### ADM-10 — Visit history and review

- Client, Server and Shared passed [CI at `0f9fab0`](https://github.com/Kargnin/sales-app/actions/runs/49978462930). The first Client attempt hit Jest’s five-second timeout in the Order fulfilment test. The Client job passed on one rerun without code changes.
- **Server evidence.** The [evidence evaluator](../../../server/src/services/visit-evidence.service.ts) uses the original Shop location revision, two fresh readings and a live-camera receipt. The 60-second limit is measured at evidence capture. Upload delay alone does not invalidate the readings or photo.
- **Completion.** A qualifying check-in remains pending until the [Session completes](../../../server/src/services/visit-session.service.ts) on time with or without an Order. Insufficient evidence and late completions go to Admin review. A valid late Order is retained on a Visit Review Hold. An expired or force-closed Session stays closed.
- **Retention.** On-time automatic verification or the final Admin decision starts one calendar year of evidence retention. An abandoned Session without completion has no final decision or purge deadline. Owner review of that case remains open before release.
- **Admin workflow.** Choose **View all** under **Recent visits** on the Dashboard or open **Visit history** in the side menu. Notifications open the matching Visit. Filter by date, Salesman, Shop or verification outcome. Only submitted completions needing a decision enter the review queue. The [private photo viewer](../../../client/src/features/visits/visit-photo.tsx) fetches on demand and hides the image when navigating away. Access denial hides cached data.
- **Independent verification.** Engineering review and 782 tests across 74 suites passed without skips, including 431 Server, 108 Shared and 243 Client tests. Clean exports for Android and web and the standard build and emulator checks passed. The [API tests](../../../server/src/__tests__/visit-review.test.ts) cover conflicting decisions and late work. The [client tests](../../../client/src/__tests__/features/Visits.test.tsx) cover stale reads, retry, prior cancellation and role boundaries.
- **Android emulator.** Synthetic visits on a Pixel 7 API 34 emulator exercised filters, keyboard-open confirmations, private photo denial and retry, links and Back navigation. Accepting a Visit released only its Visit Review Hold. Rejection preserved the open Order and placed it on Order Review Hold. After force-close, a late Order kept the Session closed and entered the review queue.
- **Release checks.** At ADM-10 the [manifest](../../../firestore.indexes.json) preserved 57 existing composite indexes and added 16 for Visit search and review. ADM-12 added a sessions index. Verify the new indexes and queries before hosted use. ADM-13 verified on-screen Back from a linked Shop. ADM-14 replaced the native photo conversion with Expo Image. Salesman capture and physical GPS and camera checks remain at SAL-05 and SAL-09.

### ADM-09 — Team management

- Client, Server and Shared passed [CI at `d843f2c`](https://github.com/Kargnin/sales-app/actions/runs/49975505861).
- **Workflow.** The Administrator is read-only. Search Salesmen by username or filter by active, awaiting first sign-in or inactive status. Direct profiles and live invitations reserve seats. A matching verified account is required to join. The Admin can edit the phone, change access, replace or revoke a link, or separately confirm permanent offboarding. See the [server demo](../../../server/README.md#team-demo).
- **Retry behavior.** A delayed retry can return a profile that another session has already reactivated. The [profile](../../../client/src/features/team/salesman-profile.tsx) now reports the returned status and clears feedback after a later status change. [Router tests](../../../client/src/__tests__/features/Team.test.tsx) and the [API tests](../../../server/src/__tests__/invitations.test.ts) cover replay.
- **Android emulator.** On a Pixel 7 API 34 emulator with synthetic identities, checks covered the read-only Admin, two-seat limit, uppercase search, phone edit, separate deactivation and offboarding confirmations, expired link replacement and revocation. The share chooser was dismissed without sending. On the final client revision, reactivating a pending profile still required first sign-in. Delayed retry was tested in automation.
- **Independent verification.** The initial 759-test run, server build, storage and compiled checks and both exports passed. After the delayed-retry correction, workspace typecheck and the full Client and Shared suites passed again. Combined coverage is 760 tests in 71 suites, including 421 Server, 108 Shared and 231 Client tests. A nonfatal VirtualizedList test warning remains.
- **Hosted checks.** The [manifest](../../../firestore.indexes.json) preserves the previous 55 composite definitions and adds the membership and invitation queries documented in the [Team demo](../../../server/README.md#team-demo). Confirm index readiness, hosted invitation links, actual provider sign-in and device access revocation before release.

### ADM-08 — Payments, Refunds and Order Summary

- Client, Server and Shared passed [CI at `2928a54`](https://github.com/Kargnin/sales-app/actions/runs/49973193885).
- **Ledger.** The Admin can record partial or full Payments and Refunds from Order detail. The server acknowledges each entry before the displayed balance changes. Corrections require a reason, preserve the original Payment and close permanently with the first Refund. History resolves recorder names for the Admin.
- **Summary and sharing.** [Preview and print](../../../client/src/features/orders/order-summary-actions.tsx) fetches a fresh authenticated summary. The printout excludes private history and links and shows “Not a tax invoice”. The status link comes from authorized Order detail. Since ADM-14, copy and native sharing require a demo Firebase project and both emulator hosts. Opening a share sheet does not establish delivery. RET-01 and RET-02 own public Retailer access.
- **Optional signing.** An unconfigured provider shows a disabled state without requesting an email. An incomplete provider draft permits retry with the original recipient. A cancelled request is terminal. The signing link is separate from the status link. The form and signing link stay out of the query cache and persisted Order draft. [Provider checks](../../../server/README.md#optional-order-signing) remain at REL-01. Tests used controlled provider responses. No live signing request or email was sent.
- **Independent verification.** All 750 tests passed across 70 suites without skips, including 418 Server, 106 Shared and 226 Client tests. The final run includes the draft and cancellation distinction. Typecheck, build, compiled startup and shutdown, Docker storage and Android and web exports passed.
- **Compiled API.** Concurrent Payment and Refund retries produced one entry each. A zero correction preserved the original amount. Stale corrections and corrections after the first Refund failed. A ₹1.23 Refund against ₹37.28 left ₹36.05 due back. Recording the balance brought it to zero. A fresh authenticated preview matched the redacted public response, including after balance changes.
- **Android emulator.** The rebuilt app recorded ₹100.00 on a ₹251.00 Order, corrected the Payment to ₹120.00, preserved the original and cancelled with a reason. A ₹50.00 Refund locked corrections. A final ₹70.00 Refund settled the balance and the server summary matched. On a second Order a stale ₹178.00 Payment returned HTTP 409 after another session recorded ₹15.00. **Paid in full** recorded the remaining ₹163.00 once. A failed refresh kept the acknowledged total visible and withheld stale actions until retry. The print spooler previewed one page. The native share chooser was dismissed without sending. Signing showed disabled.
- **Web.** Chromium checks covered widths down to 320 px. A 100-line synthetic Order Summary printed over seven pages with Devanagari text.

### ADM-07 — Admin Order entry, recovery and fulfilment

- Client, Server and Shared passed [CI at `abffe0b`](https://github.com/Kargnin/sales-app/actions/runs/49970382416). CI logs confirmed 730 tests across 68 suites, including 208 Client tests after the navigation fix.
- **Workflow.** Start from the Dashboard, Orders or an approved Shop. Select the Shop and intake method, add Products, review the [server-priced preview](../../../server/README.md#review-and-recover-an-order) and explicitly confirm any changed price. The searchable list includes filters for fulfilment, Holds, cancellation requests, collection and repayment. Order detail shows item snapshots, Creator and Visit information, separate histories and only permitted actions. Order notices now open the matching detail.
- **Draft recovery.** Mobile stores Product IDs and quantities for the same User and Tenant. Reopening requires a fresh Shop and intake selection and an online price check. A separate submission ID saved before posting lets **Check submission** recover an acknowledged Order without sending it again. The draft contains no customer details, prices or links. Web drafts stay in memory. Signing out or changing accounts clears the draft. There is no automatic replay.
- **Independent checks.** Before the final navigation fix, 727 tests passed across 68 suites without skips, including 416 Server, 106 Shared and 205 Client tests. Clean install, workspace typecheck, server build, compiled startup and shutdown, storage checks and Android and web exports passed. A nonfatal VirtualizedList test warning remains. The [entry tests](../../../client/src/__tests__/features/OrderEntry.test.tsx) cover late responses after draft replacement, quantity controls and Android Back. Independent recovery testing restarted both client and API after a lost acknowledgement and found exactly one Order.
- **Android emulator.** After a force-stop, the same account resumed two units. The unit price changed from ₹119.50 to ₹125.50. The Admin reviewed the new ₹251.00 total. Losing the successful response and restarting led to **Check submission**, which opened the original Order and cleared the draft and pending ID. The Admin then started preparation.
- **Navigation regression.** First opening a recovered Order from the Dashboard could leave the Orders tab stuck on detail. The [Orders stack](../../../client/app/%28admin%29/orders/_layout.tsx) now keeps the list beneath a cross-tab entry. After this change, workspace typecheck and 15 router tests passed, including three additional cases covering Shop detail, Dashboard recovery and a direct Order link. Back from an inbox notification still returns to the inbox. The Android retest opened New Order from the Dashboard, returned to the list and then the Dashboard, and reopened the list from the Orders tab. A stale cancellation returned HTTP 409 and refreshed the stage. A fresh cancellation with a reason succeeded.
- **Follow-up.** ADM-13 verified that **Review order** remains available above the Android search keyboard. Repeat on physical hardware. ADM-08 added Payment and Refund actions to the timelines. The public Retailer page remains at RET-01 and RET-02. No live provider action was needed.

### ADM-06 — Order lifecycle and financial history

- Client, Server and Shared passed [CI at `aba15c6`](https://github.com/Kargnin/sales-app/actions/runs/49966469831).
- **Order submission.** The server validates up to 100 distinct Product lines against their reviewed versions, snapshots prices and calculates exact INR totals. A direct phone Order needs no Visit. An in-person Salesman Order links to the Salesman’s Visit. Rejected Visit evidence moves an open Order from Visit review to independent Order review in one transaction.
- **Decisions and money.** The [Order policy](../../../server/src/services/order-policy.ts) supplies permitted actions and protects the original cancellation clock. Cancelling preserves collected amounts and reports repayment due. Admin Payment Corrections preserve history and close at the first Refund. Salesman history omits private references, notes and correction records.
- **Collection checks.** The [synthetic API walkthrough](../../../server/README.md#order-submission-and-ledger) verified that cancelling an unpaid or partially paid Order removes it from Pending Collection while preserving its historical Payment Status and exposing any Refund due. A timely Retailer cancellation request remains actionable after the 24-hour window. Resolving one Hold preserves unrelated Holds.
- **Optional signing.** The [signing API](../../../server/README.md#optional-order-signing) reserves one request per Order and limits it to the Admin or Salesman Creator. The PDF shows only the submitted commercial facts. Synthetic three-line and 100-line documents were checked visually for Latin and Devanagari names, exact INR amounts, IST timestamps and the final-page signature field. Unsupported names return HTTP 422. Provider calls were intercepted. No real request or email was sent.
- **Independent checks.** All 696 tests passed in 65 suites without skips, including 413 Server, 105 Shared and 178 Client tests. The Server run included 13 signing cases. Clean installation, typecheck, server build, compiled startup and shutdown, Docker storage, Android and web exports and controlled HTTP workflows passed. A nonfatal VirtualizedList test warning remains.
- **Release limits.** Documenso tokens grant full team access. REL-01 must verify a dedicated team, manual distribution without automatic mail, field placement, completed and declined requests, expiry, recovery, closure and [external erasure](../../../server/retention-erasure.md#final-closure). Removing local signing data creates a private operator task. It does not confirm deletion at the provider. Existing Order status, correction and audit indexes still require hosted query checks. ADM-07 and ADM-08 own the Admin screens.

### ADM-05 — Product catalog

- Client, Server and Shared passed [CI at `c6a9ba8`](https://github.com/Kargnin/sales-app/actions/runs/49962419381).
- **Workflow.** Admins create and edit a Product using its name and exact INR selling price. Search, name sort and the archive filter apply across pages. Archive releases the active name and removes the Firebase projection. Admins can read archived details through the API. Restore requires a unique active name and republishes the Product without changing submitted Orders. See the [catalog demo](../../../server/README.md#product-catalog).
- **Independent checks.** All 648 tests across 63 suites passed, including 178 Client tests. Workspace typecheck, server build, emulator and storage checks, compiled startup and shutdown, Android and web exports passed. Synthetic provider sessions exercised archive, duplicate-name rejection, rename and restore, stale edits, and interrupted reads. Android testing included 130% text. Web checks covered narrow and desktop layouts, keyboard navigation and edits from ₹125.50 to ₹0.01.
- **Local sign-in.** The explicit [Google-only USB profile](../../../client/README.md#google-only-usb-test) uses the local API and demo emulators. Verification checked the redirect configuration without completing a real Google sign-in. Normal development and production still require both Google and Apple.
- **Before release.** All 55 hosted composite definitions matched the [manifest](../../../firestore.indexes.json). The previous 54 were ready and the new descending Product name index was building at the last check. Confirm index readiness and hosted queries. Live providers and physical Android checks remain open.

### ADM-04 — Shop administration and location evidence

- Client, Server and Shared passed [CI at `e609fb1`](https://github.com/Kargnin/sales-app/actions/runs/49957938232).
- **Admin workflow.** The virtualized list uses server search, approval filters, optional archived results and name sorting across pages. Edit details, clear the address or explicitly replace the location. Archive and restore preserve approval and history. Web accepts manual coordinates and opens Maps externally. The native map shows the current page and lets the Admin select and move a manual pin.
- **Location confirmation.** The [server](../../../server/README.md#shop-location-confirmation) checks the reviewed version and immutable revision. A precise High or Highest current reading with an explicit non-mocked signal and positive reported accuracy up to 30 metres can become trusted. Replacing it always creates a pending, untrusted revision. The earlier Visit keeps its original revision.
- **Independent checks.** All 620 tests across 61 suites passed without skips, including 352 Server, 96 Shared and 172 Client tests. A clean install passed workspace typecheck, server build, compiled startup and shutdown, Docker storage, and Android and web exports. A nonfatal VirtualizedList test warning remains. Isolated API checks confirmed trust at 30 m and an untrusted result at 30.001 m, stale and cross-Tenant rejection, unchanged Visit history, address clearing, archive, restore and both sort directions.
- **Android emulator.** A debug-signed build rendered Google Maps tiles with three synthetic Shops. The walkthrough covered switching views, GPS denial and retry, normalized phone numbers, address clearing, editing a pin, location confirmation, archive and restore. A qualifying synthetic 12 m reading became trusted only after confirmation. Replacing it with a pin left revision 2 untrusted. A failed refresh kept the cached cards visible.
- **ADM-13 follow-up.** The Android retest kept **Continue** visible above the phone keypad. One retry restored the saved list and the pending count.
- **Release checks.** The five descending Shop sort indexes were ready by ADM-05. Verify hosted queries before release. Test GPS accuracy, permissions, mock reporting and map authorization on physical hardware with release signing.

### ADM-03 — Shop approval queue and review

- **CI.** Client, Server and Shared passed [CI at `18119ae`](https://github.com/Kargnin/sales-app/actions/runs/49953955311). The first Client attempt hit Jest’s five-second timeout in the Dashboard approval test. The targeted rerun passed without code changes.
- **Client.** The Dashboard and Shops open a [paginated queue](../../../client/app/shop-approvals/index.tsx). A pending Shop card or notification opens [its review](../../../client/app/shop-approvals/%5Bid%5D.tsx). The Admin confirms decisions and must give a reason for rejection. If someone else decides first, the screen refreshes and asks the Admin to check the latest details.
- **Server.** Use the [pending filter and review API](../../../server/README.md#shop-review) to load the current location revision, registrant, last rejection reason and a page of history. The API resolves names from current membership and displays permanently offboarded registrants as “Former Salesman”. Approval leaves location trust unchanged.
- **Demo.** Run `npm run test:emulator --workspace=server`. The [review suite](../../../server/src/__tests__/shop-review.test.ts) exercises the role and Tenant boundaries, archive conflicts, immutable location evidence, retries, competing Admin sessions and resubmission under the same Shop ID. The registering Salesman receives one `shop_detail` notice per decision.
- **Independent verification.** All 596 tests passed across 61 suites, including 342 Server, 92 Shared and 162 Client tests. Workspace typecheck and the server build passed. Two concurrent Admin sessions submitted opposite decisions for the same version. One committed and one received HTTP 409. The Salesman received one notice. After the final UI fixes, 50 targeted tests and the browser and Android emulator rechecks passed.
- **Android emulator.** The Admin opened the review from the inbox and rejected the Shop with a required reason. The keyboard left both actions visible. The registering Salesman corrected the location and resubmitted through the API. The Admin approved the same Shop at version 5. The pending count fell to zero and the second location revision stayed untrusted. Both notices linked to that Shop. A failed refresh kept saved details visible and disabled decisions until a successful retry.
- **Before hosted use.** The two audit history indexes for descending Shop version, with and without the rejection filter, were ready by ADM-04. Verify readiness and hosted queries before release.

### ADM-02 — Admin notification inbox

- Client, Server and Shared passed [CI at `0aaa7b8`](https://github.com/Kargnin/sales-app/actions/runs/49950060908).
- **Client.** The Admin bell opens a [paginated inbox](../../../client/app/notifications.tsx) with a badge, refresh, read actions and offline or retry states. Shop notices open the matching Shop detail. ADM-03 adds the review decision. ADM-07 connects Order rows to detail. ADM-10 connects Visit notices to the matching Visit details. Push delivery stays deferred.
- **Test results.** Independent engineering review passed. All 582 local tests passed, including 338 Server, 91 Shared and 153 Client tests. Workspace typecheck and the Android and web exports passed. Chromium checks used synthetic responses at widths from 320 to 1280 pixels. At 200% text the title wraps to keep Refresh reachable.
- **Android emulator.** Opening a Shop notification showed the correct pending Shop. Hardware Back returned to the inbox and then the Dashboard. In the final run, marking the single notice read cleared the count. Refresh found a new Shop submitted from another session. Marking all read cleared the bell again. Full TalkBack and physical-device checks remain open.
- **Independent verification.** Two Admin sessions exercised 411 notifications. A notice delivered between read-all batches remained unread. Compaction removed eligible read rows after 90 days and preserved the source audit. The first-page cutoff remains fixed across continuation and retry.
- **Server demo.** Run `npm run test:emulator --workspace=server`. The [inbox tests](../../../server/src/__tests__/inbox.test.ts) register a Shop as a Salesman, read the pending notice in a second Admin session and verify the original session's badge. The same suite pages through 201 notices and verifies a delayed delivery survives a read-all retry.
- **Operations.** The [API and cleanup schedule](../../../server/README.md#notification-inbox) cover read acknowledgements, active recipients and 90-day compaction of read rows. [Tenant erasure](../../../server/src/__tests__/tenant-erasure.test.ts) also removes unread rows and undelivered jobs. At ADM-02 all 47 hosted composite definitions matched the manifest. Confirm readiness of the new delivery index and the collection group fields `notifications.readAt` and `shopNoticeOutbox.createdAt` before hosted use. Verify the worker at REL-01.

### ADM-01 — Shop lifecycle

- Client, Server and Shared passed [CI at `2ac5579`](https://github.com/Kargnin/sales-app/actions/runs/49945318212).
- The [Shop service](../../../server/src/services/shop.service.ts) checks each command against the authenticated User, Tenant and current version. Editing a rejected Shop keeps it rejected. Only the registering Salesman can resubmit it. Admin archive and restore preserve approval, location revisions, Visits, Orders and Payments. New Visits and Orders require an approved, active Shop.
- Each change records a versioned audit event. Registration by a Salesman, resubmission and review decisions also queue [notifications](../../../server/README.md#shop-notification-delivery) in the same transaction. The dispatcher checks the recipient before delivery and retries up to 25 queued notices per minute per process.
- **Demo and verification.** The [lifecycle suite](../../../server/src/__tests__/shop-lifecycle.test.ts) follows a correction through approval, races approval against archive and collects an existing balance while archived. The [event suite](../../../server/src/__tests__/shop-events.test.ts) covers rollback, interrupted delivery, retries and inactive recipients. Independent review, workspace typecheck and server build passed. All 422 tests ran without skips, including 333 Server tests in 30 suites and 89 Shared tests in six suites. Isolated HTTP and emulator checks confirmed same-Shop resubmission, archive safety and one inbox entry even after failed delivery and retry.
- **Before release.** Verify the [collection group index](../../../firestore.indexes.json) for `shopNoticeOutbox.createdAt` and check delivery on the hosted worker. This API change has no device or provider flow. ADM-02 through ADM-04 cover the inbox and Shop screens.

### ADM-00 — Order cancellation on Shop rejection

- Client, Server and Shared passed [CI at `4d51abf`](https://github.com/Kargnin/sales-app/actions/runs/49943816909).
- **Behavior.** Pending Shops cannot receive Orders, so rejection normally records zero cancellations. The [Order lifecycle](../../../server/src/services/order.service.ts) handles any open pre-dispatch Orders in the Shop rejection transaction. It records the Admin, reason and time, updates Tenant and Creator revenue, keeps Payments and Corrections intact and shows the collected amount due back. The Shop audit stores the count. The API still returns the Shop.
- **Transaction size.** Each affected Order can require five writes covering the Order, audit, two notices and Creator total. The query reads one beyond 50 eligible Orders to bound this work to 250 writes plus the fixed Tenant and Shop updates. A 51st result aborts the entire command with HTTP 409. Only synthetic fixtures put a Shop with existing Orders back into review.
- **Independent QA.** Workspace typecheck and server build passed. All 322 Server tests in 28 suites and 87 Shared tests in six suites passed without skips. All six [Shop rejection tests](../../../server/src/__tests__/shop-rejection.test.ts) passed, including rollback after staged cancellation, prior dispatch history and competing Retailer cancellation.
- **Before release.** The hosted [Order index](../../../firestore.indexes.json) on `shopId`, `cancelledAt`, `dispatchedAt` and `fulfilmentStage` reported ready. Confirm query coverage before release. This server-only change has no device or provider flow.

### FND-08 — Retention, offboarding and Tenant closure

- **Implementation.** The API revokes access immediately. Permanent offboarding preserves opaque actor references and active business history. The sole Admin can cancel closure before the 30-day deadline. A bounded server worker removes eligible data, protects holds and disputes, and seals records only for a documented obligation with a future end date. Visit evidence becomes eligible one calendar year after final resolution. ADM-09 and ADM-12 own Team and closure controls. ADM-10 owns the Admin review decision that starts the evidence clock.
- **Regression fixes.** Restore replay now handles provider identities and invitations from snapshots predating membership. An expired obligation cannot release an independent hold or dispute. Blocked work waits for a deadline or an hourly recheck so other due jobs can proceed.
- **Local QA.** All 549 tests passed in 53 suites without skips, including 316 Server tests in 27 suites, 87 Shared in 6 and 146 Client in 20. [Client, Server and Shared CI passed at `8a470df`](https://github.com/Kargnin/sales-app/actions/runs/49940854676). These checks use synthetic fixtures only. No hosted deletion, paid service or backup configuration is part of this verification.
- **Compiled walkthrough.** In isolated emulators with a synthetic Google exchange, QA confirmed offboarding, rejection of stale sessions and links, Admin-only cancellation during grace, and replay of snapshots taken before membership or invitation acceptance. The compiled server refused an incomplete ledger and passed health and shutdown checks. The worker enforced the exact 30-day deadline, preserved an active hold after an obligation expired, deferred blocked work for an hour and woke it on release.
- **Indexes.** The [index manifest](../../../firestore.indexes.json) adds three single-field collection group indexes on `tenantId` for `payments`, `corrections` and `refunds`. These have not been applied to hosted Firestore. Deploy and verify them before hosted erasure checks.
- **Before release.** The [runbook](../../../server/README.md#retention-operations-and-restore) proposes seven days of point-in-time recovery and a 30-day maximum age for backups and restore copies. Receipt cleanup begins at 35 days in code. The hosted schedule has not been applied. Review clearing free-text Visit notes at evidence purge while retaining the review reason. REL-01 must confirm [legal categories, end dates and operator access](../../../server/retention-erasure.md), hosted provider and object cleanup, and an isolated restore with the current ledger and seals.

### FND-07 — Pagination, retries and read caching

- **Lists.** Six [API lists](../../../server/README.md#bounded-list-reads) use scoped cursors, stable ordering and at most 100 results per page. All 45 hosted composite indexes reported `READY`. The field overrides for `visitPhotos.cleanupAfter` were verified. Hosted query and access checks remain at REL-01.
- **Writes.** [Transactional receipts](../../../server/src/db/commands.ts) prevent repeated effects for the same submission. [Shop, Product and Team forms](../../../client/src/hooks/useCommand.ts) share an in-flight request across duplicate taps. After an uncertain result, explicitly resubmit unchanged details from the same mounted form. Editing, remounting, signing out or restarting can create a new attempt. Check the current record before submitting again in those cases. No offline queue or automatic replay.
- **Reads.** The in-memory cache uses Tenant and User keys. It trims idle, unused entries toward 32 queries, while preserving active views and requests. Product press or focus can start one authorized Firebase detail read. Active queries revalidate on reconnect.
- **Independent verification.** Engineering review and clean local QA passed. All 525 tests ran across 50 suites with no skips, including 294 Server, 85 Shared and 146 Client tests. Typecheck, build, compiled checks, storage checks and exports passed.
- **Compiled API.** After discarding the first responses for Product, Order and Payment creation, QA signed in again and retried each command with its original submission ID. Each produced one business effect. A cursor walk returned all 527 Products across 106 pages with no duplicates or omissions. This API test retained the IDs explicitly. The app does not persist attempts across sign-in.
- **Android emulator.** The Pixel 7 API 34 test discarded the successful Product creation response. The form retained the name and ₹99.50 price. No automatic retry occurred. Explicit retry reused the submission ID and opened the original Product. Firestore held one Product, one active projection and one receipt.
- **Catalog refresh.** A failed refresh collapsed cached Product cards under the error message. The corrected cards size to their contents. On Android, all ten first-page cards and four second-page cards stayed readable after a failed refresh. Retry restored the list, and Next and Previous remained reachable.
- **CI.** Client, Server and Shared passed [CI at `1c09daf`](https://github.com/Kargnin/sales-app/actions/runs/49937532656). Physical Android acceptance remains at SAL-09.

### FND-06 — Private Visit photos

- **CI.** Client, Server and Shared passed [CI at `0a5bb8c`](https://github.com/Kargnin/sales-app/actions/runs/49928965835).
- **Storage.** Firestore owns metadata and Visit links. The API stores validated JPEGs in a private S3-compatible object store under [DEC-043](./decision-log.md#dec-043--private-visit-photo-storage). Unattached uploads expire after 24 hours. A 24-hour marker prevents a delayed upload or retry from restoring a discarded draft. Independent retests confirmed HTTP 409, no surviving objects and no attachment in both cancellation races.
- **Local verification.** All 482 tests passed across 47 suites without skips, including 277 Server, 71 Shared and 134 Client tests. Typecheck, server build, compiled health and shutdown, Android and web exports passed.
- **Object storage.** Independent checks with synthetic photos covered the compiled API and local S3Mock and RustFS storage, retrieval after restarts and verified removal. An anonymous RustFS object request returned HTTP 403. S3Mock alone does not test access controls. See the [reproduction steps](../../../server/README.md#private-visit-photos).
- **Android emulator.** A test-only camera screen on a Pixel 7 emulator exercised permission denial, capture, JPEG resizing, cancellation and retry. The API accepted the upload and a separate Admin session retrieved the image. The build requested no gallery or microphone access.
- **Release limits.** No physical camera or hosted bucket was tested. FND-08 owns scheduled retention, ADM-10 owns final review and SAL-05 owns the field Visit screen. At FND-06 all attempts needed review. ADM-10 adds automatic verification on qualifying completion. The [index manifest](../../../firestore.indexes.json) includes the collection group query on `visitPhotos.cleanupAfter`. REL-01 must verify a private hosted bucket, cleanup query and worker before collecting real evidence.

### FND-05 — Better Auth and Firebase read access

- **CI.** Client, Server and Shared passed [CI at `09b1a53`](https://github.com/Kargnin/sales-app/actions/runs/49921444007).
- **Working locally.** Better Auth and its Firestore adapter handle Google and Apple sign-in. The API links a verified identity to one business, a matching invitation or a directly created Salesman profile. Active members can exchange a live session for a memory-only Firebase grant for individual active Product reads. All business writes use the API.
- **Independent verification.** A clean install passed 450 distinct tests across 44 suites without skips. These include 260 Server, 64 Shared and 126 Client tests. Workspace typecheck, server build, compiled health and shutdown, Android and web exports passed. The [controlled provider tests](../../onboarding-gotchas.md#verify-without-live-credentials) substitute the external OAuth responses. They exercise registration, provider recovery, invitation consumption, session revocation and Firebase emulator access.
- **Android emulator.** On a disposable Pixel 7 running API 34, the system browser returned controlled Google GET and Apple form POST callbacks. Cancellation, signup with a synthetic identity, Team, a ₹85.50 Product via the Firebase JavaScript SDK against emulators, SecureStore recovery after restart, sign-outs and wrong-role denial passed.
- **Regression checks.** A stale browser tab received HTTP 401 on registration and sign-out after a verified account change. The new account retained its session. A directly added Salesman occupied a plan seat while awaiting activation. The compiled API reported zero active Salesmen before sign-in, one after verification and zero after deactivation.
- **Hosted status.** Firebase project `bmstudio-sales-app` uses Spark in Mumbai. Its Web app and custom-token backend were initialized and 16 indexes were ready at FND-05. See FND-07 for the updated count. Hosted Firestore still denies direct client reads. Keep those reads disabled until the REL-01 provider checks. No live OAuth, hosted Product read, store submission or physical-device acceptance is claimed.
- **Release work.** Verify Google credentials and provider configuration, Apple credentials and HTTPS callbacks, signed app IDs and the `bmstudiosales` callback scheme. Rebuild installations using the previous app ID. Review and remediate dependency findings before release. After the Express dependency updates, `npm audit --omit=dev` still reported 38 findings, including four critical. Retest after remediation. Verify hosted session issuance and revocation and deployed read rules before release.

### FND-04 — Authorization and route guards

- Admin and Salesman routes check permissions before mounting private views. Server commands check membership, Tenant and resource access. Order sharing and signing require the Admin or the Order Creator even when a colleague can record a Refund.
- Independent review, local checks and [Client, Server and Shared CI at `837ffaa`](https://github.com/Kargnin/sales-app/actions/runs/49912895692) passed. All 405 tests ran without skips across 40 suites, including 240 server, 65 Shared and 100 Client tests. Typecheck, server build, compiled startup and shutdown, Android and web exports passed. One HTTP failure did not recur on repeated runs. The [demo](./admin-first-backlog.md#fnd-04--implement-consistent-authorization-and-role-safe-route-guards) covers revocation and role boundaries.
- [Firestore rules](../../../firestore.rules) allow only a single active Product by ID under a valid session grant. At this stage the [emulator checks](../../../server/README.md#firebase-product-read-contract) used synthetic sessions. Verify the [Shop index](../../../firestore.indexes.json) on `registeredByUserId`, `archivedAt` and `name` with a protected hosted query at REL-01.
- Android smoke testing confirmed the Dashboard and Shop detail render without the previous map crash. The signed build still needs [map configuration and tile verification](../../../client/README.md#android-shop-maps). Web exposes no embedded map. Physical Android acceptance remains at SAL-09.

### FND-03 — Contracts and session state

- **Implemented.** Shared schemas validate wire values, dates, exact INR amounts, role-specific projections, pagination, errors, evidence, optional signing and sanitized analytics. The HTTP client validates responses, maps field errors, scopes private queries and separates unreachable sessions from revoked credentials. Use the [local walkthrough](../../onboarding-gotchas.md) to exercise signup, Shop and Product forms, edit conflicts and reconnection.
- **Independent local checks.** 370 distinct tests passed across 38 suites with zero skips. These include 214 server tests with Firebase emulators, 61 Shared tests and 95 Client tests. Workspace typecheck, server build, compiled health checks and shutdown on both SIGINT and SIGTERM, and Expo exports for Android and web passed.
- **Read projections.** The eight [Product snapshot tests](../../../client/src/__tests__/lib/productSnapshot.test.ts) passed in isolation and in the full Client suite. The client decoder checks active sign-in, document ID, Tenant and schema using fixtures. No direct read grant was issued.
- **HTTP smoke.** The client session store and API client ran against the compiled server and isolated emulators with simulated web platform and storage. The check covered synthetic registration, edit readback and stale-version 409, a restart without credential loss, refresh rejection, private notifications, cross-Tenant denial, ignored late responses after an account change and one-time cleanup for revoked sessions.
- Client, Server and Shared passed [CI at `28ae3d3`](https://github.com/Kargnin/sales-app/actions/runs/49906474967). FND-03 tested the earlier server-token flow. FND-05 replaces it with provider sessions. SAL-02 replaced the temporary ADM-14 access notice with the guarded field tabs.

### FND-02 — Firestore foundation

- **CI.** Client, Server and Shared passed at `e267f50` for [PR #20](https://github.com/Kargnin/sales-app/pull/20) in [run 49893461456](https://github.com/Kargnin/sales-app/actions/runs/49893461456).
- **Local verification.** All 332 tests passed without skips. The 200-test Firebase emulator suite passed twice, with 46 Shared and 86 Client tests counted once. Typecheck, server build, Android export, compiled server restart and health checks, and a concurrent payment HTTP smoke test passed. See the [FND-02 demonstration](./admin-first-backlog.md#fnd-02--establish-the-firestore-foundation).
- **Hosted Firestore.** At FND-02 the free project `bmstudio-sales-app` in Mumbai had no app data. A hosted probe returned HTTP 403 under default-deny rules. Authorized hosted reads, index coverage, contention and release provider checks remain pending.

### Upcoming acceptance

- **First demonstrations.** ADM-03 covers notification to Shop review. ADM-08 covers phone Order entry through fulfilment and payment, cancellation and repayment, plus optional signing. No Salesman UI before ADM-14.
- **Open checks.** Real Android acceptance at SAL-09 and protected hosted provider, backup and signed build checks at REL-01 remain pending. Follow the [execution plan](./final-implementation-plan.md).

## Historical audit — 31 August and 3 September 2026

The rest of this report describes the earlier implementation. Its database, authentication and signing recommendations and earlier test counts do not define or validate the current release.

## How status was assessed

A screen, route, schema, or table existing is not enough to call a feature complete. A feature is marked implemented only when its primary user workflow connects the client, authorization, API, persistence, and outcome. A server feature without a corresponding client workflow is marked backend-only; a UI that ends in a TODO, inert control, mock response, or missing route is marked partial or stubbed.

## System inventory

| Area                            | Current implementation                                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Client                          | Expo SDK 56, React Native 0.85, Expo Router, NativeWind 5, Zustand, TanStack Query, React Hook Form, Zod |
| Server                          | Express 5, Drizzle ORM 0.44 with `pg`/`node-postgres`, PostgreSQL persistence, JWT authentication        |
| Accepted v1 datastore           | PostgreSQL hosted on Neon through Drizzle (`DEC-035`; `ADR 0003`); engine port complete, deployment open |
| Shared package                  | Domain/request schemas, types, constants, and utilities shared by client and server                      |
| Defined actors                  | Admin, Salesman, and Retailer                                                                            |
| Accepted Tenant authority       | Exactly one protected Admin created at signup; every additional User is a Salesman (`DEC-031`)           |
| Accepted retention boundary     | Fixed governed policy (`DEC-036`; `ADR 0004`); no implementation exists yet                              |
| Core persisted entities found   | Tenant, User, Shop, Product, Visit, Order, Order Item, Payment, Notification, Audit Log; no Refund       |
| Client route groups found       | `(auth)` and `(admin)` only                                                                              |
| Intended Salesman landing route | `/(salesman)/visits`, which does not exist                                                               |

`DEC-035` and [`ADR 0003`](../../adr/0003-postgresql-on-neon.md) are now reflected in the runtime, schema dialect, migration chain, CI service, and integration suite. `DEC-037`/[`ADR 0005`](../../adr/0005-clean-v1-migration-baseline.md) close prototype-data disposition: v1 imports none and must freeze the accepted schema as a clean baseline before durable deployment. `FND-02` still owns that baseline, the Neon smoke/deployment, lifecycle/retention primitives, and persistence hardening.

## Overall delivery status

| Capability              | Admin          | Salesman                   | Retailer/public | Assessment                                                                                                                                   |
| ----------------------- | -------------- | -------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication          | Partial        | Partial                    | Not applicable  | Login/signup work; sole-Admin recovery is a mock; invitation/session issues remain                                                           |
| Role-safe navigation    | Partial        | Missing                    | Not applicable  | Admin routes lack a render-gating guard; Salesman shell is absent                                                                            |
| Dashboard               | Partial        | Missing                    | Not applicable  | Admin UI consumes real data but presents several metrics inaccurately                                                                        |
| Shops                   | Partial        | Backend only/partial reuse | Not applicable  | Admin CRUD and native maps are substantial; approval/lifecycle and the required non-map web path are incomplete                              |
| Embedded Admin web map  | Deferred       | Not applicable             | Not applicable  | Explicitly outside v1/E2E by `DEC-034`; broader responsive Admin web workflows remain required                                               |
| Products                | Partial        | Backend only/partial reuse | Not applicable  | Admin catalog CRUD exists; implementation diverges from the accepted minimal v1 contract                                                     |
| Inventory management    | Deferred       | Deferred                   | Not applicable  | Explicitly outside the initial scope by `DEC-021`; legacy Product stock UI is misleading                                                     |
| Visits                  | Backend only   | Backend only               | Not applicable  | Server can record/list visits; no client workflow and weak evidence policy                                                                   |
| Orders                  | Stub/prototype | Missing                    | Backend only    | Server is substantial; Admin selector does not submit; no Salesman flow or public UI                                                         |
| Payments/refunds        | Backend only   | Missing                    | Missing         | Admin-only Payment endpoints exist; accepted shared-role Refund ledger/API/UI is absent                                                      |
| Team management         | Partial        | Not applicable             | Not applicable  | List/invite exists; the accepted one-Admin invariant and safe Salesman management do not                                                     |
| Notifications           | Backend only   | Backend only               | Deferred        | Authenticated-user database inbox exists but the client bell is inert; automatic Retailer delivery is deferred to `FUT-11`                   |
| Profile/settings        | Backend only   | Backend only               | Not applicable  | `/me` read/update exists; no usable client settings workflow                                                                                 |
| Retention/erasure       | Missing        | Missing                    | Not applicable  | No evidence purge, permanent offboarding/pseudonymization, Tenant closure, legal sealing, worker, or backup replay path                      |
| Offline field operation | Not applicable | Deferred                   | Not applicable  | Initial release is online-only by `DEC-010`; revisit after connected Salesman acceptance                                                     |
| Order Summary/link      | Missing        | Missing                    | Backend only    | Public JSON exists but leaks raw tokens; authorized manual Share/Copy and public UI are missing; automatic delivery is deferred by `DEC-033` |
| Connectors/import       | Deferred       | Deferred                   | Deferred        | Phase 5 WhatsApp/Meesho ingestion remains explicitly deferred                                                                                |

No major user-facing area currently meets the strict end-to-end definition of “Implemented.” This does not mean nothing works: it means the remaining integration and invariant gaps are large enough that completion should not yet be claimed.

## Admin feature inventory

For a file-by-file map of all 17 Admin route modules, their APIs/data, and direct test coverage, see [Admin route traceability](./admin-route-traceability.md).

### Authentication and entry

| Feature           | Status  | What exists                                                           | What remains                                                                                        |
| ----------------- | ------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Admin signup      | Partial | Registration API and signup UI atomically create an Admin/Tenant      | Enforce exactly-one Admin, require/verify its recovery email, harden sessions, and add route gating |
| Login             | Partial | Login API/UI, token storage, refresh attempt, and role-based redirect | Salesman redirect is broken; refresh revocation and client/store synchronization need fixes         |
| Password reset    | Stub    | Screen and endpoint shape exist                                       | Build secure reset-token/delivery/session recovery; this blocks the sole-Admin model in production  |
| Invite acceptance | Partial | Token verification and Salesman registration route/UI exist           | Invitations are reusable stateless JWTs; generated URL is localhost; post-login target is missing   |
| Logout            | Partial | Local logout behavior exists                                          | Add server-side refresh-session revocation and guaranteed user-scoped cache/data wipe               |

### Admin shell and navigation

The Admin route group, tab shell, drawer, and six top-level destinations exist. The shell does not enforce the Admin role before rendering, and the root stack can briefly render protected content while identity hydration is pending. A Salesman can also reach Admin paths through incorrect side-menu mappings. Server checks protect many mutations, but client hiding is only a usability layer and cannot replace server authorization.

| Feature                     | Status  | Gap                                                                              |
| --------------------------- | ------- | -------------------------------------------------------------------------------- |
| Admin tab/drawer shell      | Partial | No permission-aware render gate; desktop/adaptive layout is not implemented      |
| Notification entry          | Stub    | Bell has no inbox action or unread state                                         |
| More menu                   | Stub    | Multiple items converge on a placeholder screen                                  |
| Unauthorized/loading states | Missing | Protected content can mount before redirect; no explicit unauthorized experience |

`DEC-034` keeps responsive desktop/web Admin work in v1 but excludes embedded interactive web maps from the release and end-to-end acceptance boundary. Web Admins must still be able to search, list, inspect, create, edit, approve, and review Shops and location evidence through non-map UI, including address, coordinates, source/trust/evidence, and an external Open in Maps action. Native embedded maps remain in scope. The current web Map controls and coordinate placeholder are therefore cleanup defects; the absence of a real web-map renderer is an intentional `FUT-12` deferral.

### Dashboard

The dashboard retrieves tenant metrics and recent visits. However, its labels and trends do not match the data: active accounts are shown as “Online now,” all-time visits are described as “This week,” trend values are constants, and revenue includes all non-cancelled orders. The client expects a `totalOrders` field that the server response omits. “New Order” and “View All” actions are inert, and a recent-orders component contains mock data rather than being integrated.

**Status: Partial.** The data pipeline exists, but the UI must be made truthful and actionable before completion.

### Shops

Implemented pieces include list/grid views, functional native maps, create and edit forms, detail view, delete confirmation, and server CRUD with tenant checks. A Salesman-created shop receives `pending_approval` status from the server, and dedicated Admin approve/reject endpoints exist. On web, the same routes expose Map/full-map controls but resolve to a coordinate-only placeholder rather than an interactive map.

Remaining gaps:

- There is no Admin approval queue or approve/reject UI. “Review Approval” currently invokes an order action and points at the nonexistent `/orders/new` route.
- Generic Shop update accepts `status`, bypassing the effects in dedicated approve/reject routes.
- Hard-delete routes remain even though the PostgreSQL port now uses restrictive business foreign keys. They still bypass the accepted archive/restore command model for records without dependants and provide no governed-erasure semantics.
- Editing a shop with missing coordinates silently writes Mumbai coordinates.
- The create wizard requires structured street/PIN/city/state data, then flattens it into one address string that edit cannot round-trip. The accepted v1 contract instead has one optional address line kept separate from mandatory location evidence.
- Shop capture requests Expo `Balanced` (approximately 100 m), location denial/errors silently fall back to Mumbai, and the returned source/accuracy is ignored. The schema stores only latitude/longitude, so no location is currently a Trusted Shop Location under `DEC-011`; geocoded/manual/legacy coordinates remain untrusted until separately validated.
- Web Shop list, create, edit, and detail advertise Map view, full-map picking, or expanded-map behavior that the platform implementation cannot provide. Under `DEC-034`, remove or hide those web-only controls and the misleading coordinate placeholder; complete the non-map list/search/detail, reference-location proposal/evidence, and external Open in Maps paths instead. A real embedded web map is deferred to `FUT-12`, so its absence is not a v1 gap.
- Shop profile photos are local device URIs and are excluded by the accepted v1 contract; remove or hide their input and projection rather than completing profile-media storage.
- The success screen tells a Salesman the pending Shop is ready for visits, while the server blocks visits until approval.
- Owner-name and additional-owner/contact inputs are excluded by the accepted v1 contract; remove or hide them and keep richer contact structures in `FUT-06`.

**Status: Partial and high priority.** This is the strongest Admin feature area, but lifecycle, data integrity, mandatory location Revisions/trust, the truthful non-map web workflow, and alignment with the accepted contract remain blocking. Embedded map parity on web is intentionally not blocking.

### Products

The catalog has list, create, detail, edit, and delete UI backed by Admin-authorized server CRUD. Search/filter interactions and a multi-step form exist.

Remaining gaps:

- Tax is collected and sent by the client and accepted by shared validation/tests, but is not persisted or used by the server/database. `DEC-032` now requires its removal from the Product form, contracts, fixtures, and tests; v1 must not add tax persistence or calculation.
- Product persistence, edit/detail UI, and derived badges expose a legacy `stockQuantity`, while the normal create flow defaults it to zero and labels new Products “Out of Stock.” Under `DEC-021`, this is misleading scope residue to remove or hide—not an inventory feature to complete.
- Client fields such as weight, dimensions, and material have no matching server model and no accepted v1 purpose.
- Categories are partly hardcoded while creation suggests a dynamic model; neither a category system nor SKU is currently accepted as required v1 data.
- Images remain local URIs but are excluded by the accepted v1 contract and should be removed or hidden.
- Several detail-page actions are inert.
- This feature area lacks direct client screen/workflow tests.

**Status: Partial.** CRUD is real, but it must be reconciled to the accepted name-plus-decimal-safe-INR-price contract, archive model, and immutable Order Item snapshots before Order completion. Existing extra columns and inputs are scope drift, not requirements.

### Orders, payments, and refunds

The Admin Orders index is a placeholder. A product selector can collect quantities but finishes with a TODO/back navigation instead of creating an Order, and existing calls link to the missing `/orders/new` page.

The server is significantly further along: it supports authenticated list/filter/detail/create, public token lookup/cancel, Admin-only Payment recording/mark-paid, and Admin status updates. Important invariants are not centralized or consistently enforced:

- Shared input requires client `unitPrice`, the selector does not produce it, and the server correctly reloads catalog prices anyway.
- Order placement does not read, reserve, decrement, or restore the legacy Product stock field. This is intentional for the initial release under `DEC-021`; the defect is that other interfaces still imply authoritative availability.
- The request can influence `source`; the field mixes actor and channel, has no in-person/phone distinction, and creation always writes the signed-in User into `salesmanId`, even for Admin-created Orders. This contradicts `DEC-020`'s factual Creator model and can corrupt Salesman reporting.
- The overloaded `confirmed` state is used around both ordinary creation and Admin approval even though Retailer acceptance is now explicitly presumed at submission.
- The single status mixes review, cancellation outcome, and fulfilment; it lacks Preparing and Ready for Dispatch. Any enum status can transition to any other enum status, with no Hold check or transition history. There is no distinct, reasoned Fulfilment Correction command, so factual corrections are indistinguishable from arbitrary backward changes.
- The absence of a submitted-line edit endpoint aligns with `DEC-025`; amendments and partial cancellation are not missing v1 features. The immutability boundary is not yet explicit in executable contracts or regression tests, and the client lacks the deliberate final review plus whole-Order cancellation/re-entry UX needed to make that constraint usable.
- Payment totals can race because existing totals are read outside the transaction and money uses JavaScript number arithmetic. Payments store no recording User, and the Admin-only authorization contradicts `DEC-022`'s Admin/Salesman entry model. There is no Payment UI or Order-list filtering by the accepted Paid/Partially Paid/Unpaid/Pending Collection projections.
- There is no Refund ledger, Refund Status/refundable-balance projection, post-cancellation Payment lock, pre-Refund Payment Correction command/history, first-Refund correction lock, or repayment UI. A paid Order can therefore be marked cancelled without implementing `DEC-027`–`DEC-030`'s financial record and visibility rules.
- Cancellation windows conflict: shared code says two hours while server behavior uses 24 hours and older notes mention other values. The accepted policy is not implemented: the API has no fulfilment-start boundary, Admin-reviewed Cancellation Request, independent Cancellation Hold, preserved pre-hold state, or late Admin decision path. Admin cancellation is only an arbitrary generic status assignment; it lacks the accepted reason-required pre-dispatch boundary, distinct provenance/history, dispatch race protection, preserved related records, and integration with the independent Refund model.
- Public lookup exposes the stored Order shape, including internal identifiers and token fields; authenticated generic Order lists and the creation response also expose the raw cancellation capability. There is no environment-derived `shareUrl` restricted to authorized create/detail projections, no `orders:share` policy for Admin-any-same-Tenant versus Salesman-Creator-only access, and no Admin or Salesman Share/Copy action after acknowledged submission. Under `DEC-033`, adding that manual action must not change Order state or move, pause, or restart the 24-hour cancellation clock. Automatic outbound delivery, provider integration, share/delivery tracking, retries, and reminders belong to deferred `FUT-11`, not the v1 gap list.
- Orders are not linked to a Visit and cannot implement `DEC-016`–`DEC-017`: there is no Visit Review Hold, rejected-Visit Order Review Hold, composable hold reason, exception-only path, automatic release on Visit acceptance, or explicit release/cancel decision after Visit rejection. Instead, Order `pending_approval` is derived from Shop approval status.

**Client status: Stub/prototype. Server status: Partial.** Order lifecycle work is the largest dependency for both roles.

### Team

The Admin can view team members and generate/copy a Salesman invitation link. Tenant signup already creates an active Admin, and invitation tokens already fix the invited role to Salesman. Direct user creation and some update routes also exist on the server.

The accepted v1 model is only partially enforced. `createEmployeeSchema` accepts `admin`, and the direct create route attempts to persist it instead of rejecting the privilege field and deriving Salesman. PostgreSQL's partial unique index already prevents more than one active Admin per Tenant, but that produces a persistence failure rather than an intentional role-policy response and cannot guarantee that a Tenant retains one active Admin. Sole-Admin protection remains a route-local self-deactivation check instead of a centralized transactional invariant. Under `DEC-037`, prototype rows are not imported; the clean baseline plus fresh invalid fixtures and concurrent command tests must enforce the exact-one model from the start. The Team UI must show the sole Administrator separately as read-only identity information, manage Salesmen only, and never rely on hidden controls for security.

Other gaps include Salesman edit/status actions, member detail, plan enforcement, error feedback, invitation revocation/expiry/single-use semantics, and the accepted distinction between reversible deactivation and irreversible permanent offboarding/pseudonymization. The current “Active Members” section renders the entire `/api/users` response, including Admin and inactive accounts, without filtering or accurate grouping. It generates a `localhost` link and calls it single-use even though the same token can be used repeatedly until expiry. Secure password/session recovery is also a production blocker because v1 deliberately has no replacement Admin or ownership-transfer path.

**Status: Partial.**

### Visits, notifications, profile, settings, and audit

| Feature          | Status            | Current state                                                                                                 |
| ---------------- | ----------------- | ------------------------------------------------------------------------------------------------------------- |
| Visit history    | Backend only      | Server list exists; no Admin screen/detail/filter/export                                                      |
| Notifications    | Backend only      | List/read/read-all endpoints exist; no inbox/badge/deep-link UI                                               |
| Profile          | Backend only      | `/api/users/me` read/update exists; no finished UI                                                            |
| Settings/support | Missing           | More area is a placeholder                                                                                    |
| Tenant closure   | Missing           | No restricted 30-day grace/cancel path, final erasure, or legal sealing                                       |
| Audit history    | Backend/data only | PostgreSQL table exists, but no coherent population path, actor/tenant-aware interface, retention rule, or UI |

## Salesman feature inventory

### Current usability

A Salesman cannot currently enter a working application experience. Login redirects to `/(salesman)/visits`, but no `(salesman)` route group exists and the root stack does not register one. Salesman drawer definitions point at Admin paths. This is the first visible blocker, but building the shell before completing the shared foundations and implementing the accepted shared Order contracts and lifecycle policies would create rework.

### Capability matrix

| Feature                        | Status                        | Existing foundation                                             | Missing work                                                                                                                                                                         |
| ------------------------------ | ----------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Salesman shell                 | Missing                       | Role is recognized by auth code                                 | Route group, tabs/drawer, guard, unauthorized/loading/connectivity-required states                                                                                                   |
| Available Shops/My Submissions | Partial backend               | Authenticated Shop reads and reusable Shop cards/maps           | Role/status projections, Salesman routes, pagination, and status-correct actions; current list exposes every tenant Shop status                                                      |
| Register Shop                  | Partial reusable UI/backend   | Admin-routed multi-step form; Salesman creation becomes pending | Salesman-owned route, accepted minimal Shop inputs, truthful pending UX, `High`/`Highest` capture with source/accuracy/trust, no fabricated fallback, acknowledged online submission |
| Shop approval feedback         | Backend only                  | Approval/rejection creates notification records                 | Client inbox, push/deep link, correction/resubmit flow                                                                                                                               |
| Visit check-in                 | Backend only                  | Salesman-only create/list API and distance calculation          | Accepted Session/review states, live-camera evidence, Admin review, accuracy/age checks, idempotent online transitions                                                               |
| Place Order                    | Missing client/partial server | Product reads and Order creation API                            | Visit linkage, catalog/order UI, lifecycle and price-authority correctness, review/submit/receipt/share                                                                              |
| Record Payment/Refund          | Missing client/partial server | Admin-only Payment/mark-paid endpoints and three Payment states | Shared entry, actor provenance, safe totals, Refund ledger/UI, pre-Refund Admin Correction, first-Refund lock, and internal/public projections remain missing                        |
| Visit/Order history            | Missing                       | Server lists can self-scope Salesman                            | Paginated screens, detail/timelines, retry/correction and sync state                                                                                                                 |
| Dashboard                      | Missing                       | Server response is role-aware                                   | Salesman metrics/actions UI with truthful definitions                                                                                                                                |
| Notifications                  | Backend only                  | Database inbox routes                                           | Inbox/badge/push registration/deep links                                                                                                                                             |
| Profile/settings/support       | Backend only/missing          | `/me` exists                                                    | Client workflows and safe network/session failure handling                                                                                                                           |
| Offline support                | Deferred                      | None beyond token storage                                       | Explicitly excluded from initial release; future `FUT-01` must design it deliberately                                                                                                |

### Visit behavior found on the server

The API accepts one client coordinate, calculates distance against a fixed 50 m tolerance, and stores visits outside it with `gpsVerified=false` while returning success. Photo evidence is optional. It does not implement the accepted Start/Complete Visit Session, one-active-Session rule, trusted Shop location, two-reading/3-second sampling/50-metre consistency policy, reported accuracy, 60-second capture-age rule, permission/mocked-location evidence, or review lifecycle. A Salesman can visit any approved Shop in the tenant, which matches the accepted open-service model. The visit notification also stores the Salesman ID as the related entity instead of the newly created Visit ID.

The accepted policy now automatically verifies only against a trusted Shop coordinate when two precise current readings taken at least 3 seconds apart are each within 50 m, report accuracy of 30 m or better, are no more than 60 seconds old at evidence capture, have centres no more than 50 m apart, and live-camera evidence is present. All failed or insufficient evidence is retained as a review-required Visit Attempt. The Admin may accept or reject it, and manual acceptance remains distinguishable from automatic GPS verification. Under `DEC-036`, the raw photo and precise GPS evidence then become purge-eligible one year after final automatic/Admin resolution unless an open review, dispute, or legal hold blocks deletion; a non-reconstructive outcome/review summary remains. The current API implements neither the review lifecycle nor any evidence-retention eligibility or purge behavior.

### Network failure and deferred offline behavior

On startup, auth hydration calls `/api/users/me`. Any failure—including an ordinary network outage—deletes stored credentials. This remains a session-handling bug even for an online-only release: the app should retain valid credentials and show “connection required,” not claim the credentials are invalid.

Persisted offline screens, drafts, and mutation replay are not implemented and are now intentionally deferred rather than required for initial Salesman acceptance.

## Retailer/public experience

The server exposes public token-based JSON endpoints to look up and cancel an Order. Conditional cancellation protects against some double actions, and rate limiting exists. There is no public mobile/web page, minimal redacted response contract, printable non-statutory Order Summary, accepted four-field Refund summary, environment-derived `shareUrl`, or manual Share/Copy flow after acknowledged submission. The raw cancellation token is currently exposed in public storage-shaped responses and authenticated generic Order lists instead of being confined behind an authorized create/detail projection. `DEC-033` permits an Admin to share any same-Tenant Order and a Salesman to share only an Order they created; the server must enforce this resource policy, while client button visibility is only presentation. Manual sharing is repeatable and is not proof that a message was sent, delivered, or read, so v1 adds no provider, delivery/share-attempt state, retries, or reminders. Sharing never changes Order validity or moves, pauses, or restarts the cancellation clock. If nobody shares the link, the Order remains valid but the Retailer has no public self-service access. Automatic SMS/WhatsApp delivery is intentionally deferred to `FUT-11`, not missing v1 functionality. No confirmation endpoint is needed under `DEC-012`: submission already presumes Retailer acceptance. Recording a Refund intentionally adds no event-specific notification in v1. The schema also has no separate intake method. Active logs/tests/copy still call this response an invoice, while the Product client/shared contract contains an ignored `taxRate`; both now contradict `DEC-032` and must be removed rather than completed. Signature capture is intentionally deferred by `DEC-013` rather than a missing initial-release feature.

**Status: Backend only.** Complete this after the Admin and core Salesman Order lifecycle is stable.

## Shared/backend foundations

### Retention and erasure

`DEC-036` and [`ADR 0004`](../../adr/0004-governed-retention-and-erasure.md) now settle the v1 policy, but no corresponding implementation exists. The PostgreSQL schema uses restrictive business foreign keys, but it has no final-review resolution, `purgeAfter`, dispute/legal hold, permanent-offboarding, Tenant-closing/grace, legal-seal, worker-claim/result, or purge-receipt state. Shop and Product routes still expose hard deletes instead of archive/restore, Visit evidence is only a photo URL with no object-deletion coordination, and there is no Tenant closure or User pseudonymization path. Notification rows are not distinguished from minimal audit history, sessions cannot be comprehensively revoked, and no bounded backup/PITR age-out or restore-time purge replay is documented.

**Status: Missing and P0 before production.** Implement the explicit server-derived eligibility plus idempotent application worker in `FND-08`; update the PostgreSQL baseline, sessions/offboarding, durable media, Admin Team/settings surfaces, and release runbooks through their linked tasks. Do not substitute direct client deletes, foreign-key cascades, or a database TTL.

### Meaningfully built

- Active-user and token-version checks run on authenticated requests.
- Most protected handlers manually scope tenant reads and writes.
- Salesman Order list/detail and Visit list behavior self-scope to the signed-in user; this blocks `DEC-028`'s same-Tenant Refund by another Salesman, and no Visit-detail endpoint exists yet.
- Product write and Order payment/status routes enforce Admin role on the server.
- Order creation reloads product prices instead of trusting client totals.
- Shop creation derives tenant, creator, and initial status server-side.
- Public Order cancellation uses token, status, and time checks with a conditional update, which is a useful concurrency seam but only partially matches `DEC-014`.
- Notification list/read operations scope both tenant and user.
- The former MySQL-bound server integration corpus has been ported and passes 151/151 against PostgreSQL 17. This validates the current local/CI engine path, but not Neon-specific connection/TLS behavior or the still-missing transaction/concurrency cases.

### Partial or unsafe foundations

| Foundation          | Status                 | Main issue                                                                                                                          |
| ------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Authorization       | Partial                | Static roles/manual filters; shallow `tenantScope`; no centralized lifecycle/provenance policy Module; no client render gate        |
| Sessions            | Partial                | Refresh token version is not checked in refresh flow; no rotation/reuse detection/server logout; client state can desynchronize     |
| Invitations         | Partial                | Reusable signed token, no record/revocation, hardcoded link, no shared runtime validation at registration boundary                  |
| Admin cardinality   | Unsafe/missing         | Direct create accepts Admin; no schema invariant; peer deactivation can produce zero Admins; secure sole-Admin recovery is absent   |
| API contracts       | Partial                | Client generics are not runtime validation; client/server types disagree on dates, decimals, errors, and fields                     |
| Pagination/search   | Partial                | Several unbounded lists; page/limit are not consistently bounded/validated; client filters whole arrays                             |
| Media               | Missing infrastructure | Pickers return local URIs; there is no validated durable upload/storage flow                                                        |
| Retention/erasure   | Missing                | No explicit eligibility/holds, purge worker, pseudonymization, closure grace/sealing, or backup replay                              |
| Database platform   | Partial                | Runtime, schema, config, tests, and CI use PostgreSQL 17; protected Neon deployment/smoke and connection-behavior validation remain |
| Database migrations | Implemented foundation | A tracked PostgreSQL baseline, snapshot, and journal apply cleanly and reapply as a no-op; lifecycle/retention additions remain     |
| Audit log           | Partial                | The PostgreSQL table is migrated, but recording, actor/tenant context, retention semantics, and access interface are incomplete     |
| Server testability  | Partial                | Server starts listening on import, complicating isolated app tests                                                                  |
| Tier enforcement    | Missing                | Free-tier constants exist but are not enforced consistently                                                                         |

## Test and validation baseline

### Original audit snapshot — 31 August 2026

| Check                       | Result       | Qualification                                                                                            |
| --------------------------- | ------------ | -------------------------------------------------------------------------------------------------------- |
| Root typecheck              | Passed       | Shared, server, and client all passed                                                                    |
| Server build                | Passed       | Production TypeScript build completed                                                                    |
| Shared unit tests           | 25/25 passed | Current environment                                                                                      |
| Client tests                | 86/86 passed | 11 suites; strongest coverage is primitives, maps, and Shop components                                   |
| Server non-DB tests         | 27 passed    | Middleware/GPS plus health rerun outside the listener-restricted sandbox                                 |
| Server DB integration tests | 124 skipped  | Local MySQL/Docker was unavailable in the audited snapshot; this is retained only as historical evidence |

### PostgreSQL implementation validation — 3 September 2026

| Check                             | Result         | Qualification                                                                                           |
| --------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------- |
| Drizzle committed-migration check | Passed         | Tracked PostgreSQL baseline, snapshot, and journal are internally consistent                            |
| Fresh migration                   | Passed         | Clean PostgreSQL database reached the tracked baseline through `db:migrate`                             |
| Migration reapplication           | Passed         | Reapplying the committed chain completed as a no-op                                                     |
| Server DB integration tests       | 151/151 passed | PostgreSQL 17 local/CI engine path; missing domain concurrency cases remain                             |
| Guarded seed                      | Passed         | Explicitly acknowledged run against an identified disposable local PostgreSQL database                  |
| Neon compatibility smoke          | Not run        | Connection/TLS/migration compatibility against the deployed provider remains an `FND-02` acceptance gap |

The PostgreSQL suite is now a valuable foundation. It should not be used to infer end-to-end readiness: transaction/concurrency coverage remains incomplete, and the most important Admin Orders, Products, Team, approval, role navigation, and Salesman workflows are absent or lightly covered.

### Plan-finalization verification — 3 September 2026

Root typecheck, the server build, 25 shared tests, and 86 client tests passed. A plain server-test run without `DATABASE_URL` exposed an `FND-02` bootstrap defect: fatal runtime config executed during test discovery, so nine suites failed before the intended database-availability helper could report recovery; 26 middleware/GPS tests passed. With an explicit unreachable local URL, all 124 DB tests skipped as intended, but importing suites attempted to listen and the health test failed with the sandbox's `EPERM`, confirming the separate app/listener defect. Neither result invalidates the earlier configured-PostgreSQL 151/151 result, but contributor guidance and the plan now state the actual prerequisite until bootstrap is decoupled.
