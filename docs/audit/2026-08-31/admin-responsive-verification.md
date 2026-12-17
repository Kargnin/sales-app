# ADM-13 Admin layout and interaction checks

17 December 2026 · [Acceptance checklist](./admin-first-backlog.md#adm-13--admin-responsive-accessibility-and-performance-pass)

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

A 2,048 × 1,232 JPEG used 1,699,685 bytes. The private endpoint returned HTTP 200 with `no-store`. The [client](../../../client/src/lib/http.ts) encodes the validated JPEG bytes directly, avoiding the native blob and file-reader round trip.

| Sample                 | Process PSS (KiB) |
| ---------------------- | ----------------: |
| Before preview         |           638,785 |
| After first open       |           694,835 |
| Peak across four opens |           751,795 |
| After navigating away  |           728,295 |

Proportional set size (PSS) covers the whole app process, including shared memory apportioned to the app. The final sample remained 89,510 KiB above the starting value. These samples do not isolate the image allocation or establish long-term memory use. Repeat the navigation and photo test on physical Android hardware. Verify TalkBack feedback and outdoor readability there as well.
