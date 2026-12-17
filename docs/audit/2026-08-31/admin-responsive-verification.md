# ADM-13 Admin layout and interaction checks

17 December 2026 · [Acceptance checklist](./admin-first-backlog.md#adm-13--admin-responsive-accessibility-and-performance-pass)

The ADM-13 and ADM-14 measurements below predate the Umami change. They do not verify the [current reporting path](./implementation-status.md#umami-reporting).

## Layout

Use the window width in dp divided by the system font scale, with a minimum divisor of one. A larger font therefore gets more space per control. The desktop menu reserves 256 effective dp.

| Available width | Admin navigation and content                                                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Below 768 dp    | Five bottom tabs, a modal side menu and Shop cards. The grid narrows to one column as text grows.                                                                         |
| 768–1,023 dp    | Bottom tabs and drawer. Shop rows expose phone, approval and action together. Shop and Order details split into columns when content has 768 effective dp.                |
| 1,024 dp and up | Persistent side navigation replaces the tabs. The inner layout uses the remaining width. The Dashboard fits four metrics at 900 effective content dp for ordinary totals. |

## Browser checks

Playwright ran the local Expo web export in Chromium and WebKit on macOS with reduced motion requested. Each run used an isolated browser context. Local request interception served 500 synthetic records each for Orders, Visits, Shops and Products, and delayed API replies by 250 ms. Lists returned ten records per page and the Dashboard requested three per recent section. No hosted services were contacted.

| Single run, milliseconds | Cold Dashboard | First Orders | First detail | Back to list | Reopen detail | Session recheck to sign-in |
| ------------------------ | -------------: | -----------: | -----------: | -----------: | ------------: | -------------------------: |
| Chromium, 1,366 × 820    |          1,170 |          319 |          307 |           22 |            26 |                        283 |
| WebKit, 360 × 820        |          1,287 |          390 |          322 |           32 |            26 |                        289 |

Times run from navigation or keyboard activation to a visible record, item or list count. Back and reopen measure cached content while refresh runs. The last column starts at a browser focus event and includes the delayed HTTP 401. These samples include browser automation overhead. They cannot predict production latency, Firestore query performance or device frame rates.

- Open Dashboard → View all orders → first Order → Back → reopen. Scroll to Next, verify page 2 of 50, return, search for no matches and clear. Ten rows were accessible on the loaded page. Retry recovered a simulated HTTP 503.
- Use Enter on desktop navigation, open a Shop and return, then visit Catalog and Team. The Shop list and details had no embedded map. Resize across 320, 360, 768, 1,024 and 1,366 px. At 360 px the long greeting kept both buttons visible and the Catalog displayed ₹9,87,65,43,210.99 on one line.
- Tab in Chromium and Option+Tab in WebKit cycled through the drawer without entering the page behind it. Escape restored focus to the drawer or filter opener. Enter activated the phone tabs. The dimmed backdrop no longer takes keyboard focus.
- Opening Catalog requested no Firebase token. Quickly focusing two Products started one token request within 60 ms. The fixture denied that exchange. A failed session recheck cleared private rows before a fresh load with a different synthetic account. [Client tests](../../../client/src/__tests__/features/CatalogAndDashboard.test.tsx) verified successful prefetch reuse and discarding a late result after an account change using a mocked SDK read.
- Calculated text contrast was 6.61 to 1 for active navigation on canvas, 6.06 to 1 on its selected background, 9.42 to 1 for graphite on white and 5.30 to 1 for the notification count on orange. Browser checks covered visible labels and 48 px primary targets. Physical glare and screen-reader speech still require device verification.

## Independent Android verification

The Pixel 7 ARM64 emulator ran Android API 34 and Expo SDK 56 at 360 dp with 130% text. The build included the Android crash plugin with reporting off. The local API served 1,001 synthetic Shops, 1,000 Products, 25 Orders and 25 Visits.

- The Dashboard showed ₹2,74,050.15 and wrapped a long greeting. Its menu and notification controls were at least 48 dp. The five labeled tabs were 58–96 dp wide and 61 dp tall. The drawer shortened a long profile name, and Android Back closed it.
- White status icons remained visible over the [neutral inset](../../../client/src/components/layout/modal-status-bar.tsx) in both the drawer and Order Summary. The inset takes its height from the parent safe area and ignores touches.
- **View shop** from Visit details showed an on-screen Back button. Entering a Shop phone number kept **Continue** available above the keyboard. A simulated HTTP 503 preserved Shop cards. One retry refreshed both the list and pending count. The native map showed tiles and ten markers.
- **Review order** remained visible and tappable during Product search. With a 50-character Creator name and large text, one swipe revealed the first result with the keyboard still open.
- During a 1,750 ms press on a Product, the Firebase exchange started at 233 ms and finished at 989 ms, before release. Switching accounts during a delayed Catalog request closed the old connection. The second Tenant saw its own single Product and no prior draft. The app requested a fresh exchange and denied a deep link to the first Tenant’s Product.

### Navigation samples

Android Debug Bridge sampled the first stable screen pixels. Times include input and capture overhead on a shared debug emulator. The cold Catalog request had 700 ms of added proxy delay. The first Product detail exchange had 720 ms of added delay.

| Transition           | First view (seconds) | Warm view (seconds) |
| -------------------- | -------------------: | ------------------: |
| Catalog              |            2.59–3.12 |           0.72–1.10 |
| Product detail       |            2.51–2.77 |           1.09–1.33 |
| Map with ten markers |            3.64–3.99 |           1.67–2.33 |

Returning to the Shop grid took 0.60–1.06 seconds. Opening a Shop from a marker took 1.33–1.80 seconds. The emulator showed substantial stutter with profiling active. The timing ranges combine cache and network effects. Measure frame pacing on a physical device with a release build before judging smoothness.

### Visit photo memory

**ADM-14 follow-up.** The original debug run ended 89,510 KiB above baseline after four previews. Two local ARM64 release builds reproduced the same workload on the Pixel 7 emulator with embedded production JavaScript, Metro stopped, Maps and PostHog disabled, and a test certificate. Only the QA builds allowed cleartext traffic to the loopback API. The same synthetic Admin opened the same authenticated 2,048 × 1,232 JPEG of 1,699,685 bytes from local storage behind the API.

For each build, open **View photo** and tap **Hide photo** four times per batch. Wait four seconds after each batch and record whole-process proportional set size (PSS) using `adb shell dumpsys meminfo com.bmstudio.salesapp`. After five batches, leave and reopen the Visit, then run four more batches in the same process. No forced garbage collection was used. Each build issued 36 separately authorized HTTP 200 JPEG requests with `Cache-Control: no-store`.

| Sample         | JavaScript data URI PSS (KiB) | Expo Image PSS (KiB) |
| -------------- | ----------------------------: | -------------------: |
| Before preview |                       232,046 |              234,765 |
| 4 opens        |                       316,376 |              240,311 |
| 8 opens        |                       323,092 |              242,035 |
| 12 opens       |                       358,252 |              241,435 |
| 16 opens       |                       364,500 |              243,395 |
| 20 opens       |                       391,536 |              243,731 |
| 24 opens       |                       407,980 |              247,416 |
| 28 opens       |                       452,116 |              249,660 |
| 32 opens       |                       467,502 |              250,160 |
| 36 opens       |                       478,750 |              251,384 |
| After leaving  |                       466,842 |              251,407 |

Growth over 36 opens fell from **240.92 MiB to 16.23 MiB**. PSS includes the app’s share of shared memory. This sample covers a bounded run on one emulator. Repeat the test on physical Android hardware to assess longer sessions, TalkBack feedback and outdoor readability.

### Visit photo access and cleanup

The [native viewer](../../../client/src/features/visits/visit-photo.tsx) uses Expo Image 56.0.13 with `cachePolicy="none"`. The [request](../../../client/src/lib/http.ts) supplies the provider cookie and expected User directly to the native decoder. The app keeps JPEG bytes out of JavaScript, drafts and the query cache on native. A failed image load triggers a fresh Visit read because Expo Image omits the HTTP status from its error event.

The first native build exposed the Visit URL in Glide diagnostics. A separate build used a fresh random key per preview. Its PSS went from 242,262 to 244,264 KiB after 12 more opens. An HTTP 403 on the photo alone left **Retry photo** available after the Visit read succeeded. Cancelling a delayed request closed its connection before the response body arrived and the image stayed hidden.

A second session for the same synthetic Admin revoked the mobile session. The photo and subsequent Visit read both returned HTTP 401. The app cleared the Visit and returned to sign-in. A scan of 326 Android app log lines from the final checks matched no cookie, bearer token, JWT, email, synthetic name, Visit path or known entity ID. The disposable keys did appear.

Playwright exercised the exported web app in Chromium and WebKit against a loopback HTTP fixture on a separate origin. Both sent a synthetic session cookie and the expected User header on explicit requests. Both rendered a 320 × 210 JPEG, revoked the temporary object URL on hide, recovered from a photo-only HTTP 403 through **Retry photo**, and removed Visit details after HTTP 401. [Component tests](../../../client/src/__tests__/features/VisitPhoto.test.tsx) also cover late credentials, account changes, invalid browser images and cancellation.
