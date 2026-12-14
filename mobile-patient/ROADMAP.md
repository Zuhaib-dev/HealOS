# HealOS Patient Mobile

Architecture review and implementation roadmap · 13 December 2026 · baseline `8338c17`

**First useful release** — an existing patient can sign in, see their next visit in clinic time, refresh it and sign out on a shared phone. Prove that switching accounts leaves no data behind before adding clinical history or writes. Android leads device testing. Keep one Expo and React Native TypeScript codebase and verify iOS at each milestone.

This review follows the checked-in web client, Express handlers, models and tests. It makes no claims about deployed indexes, provider settings, measured performance or regulatory compliance. Use synthetic accounts and an isolated database until the privacy and release checks below pass.

## Implementation status

Phases 0 through 6 have an Expo preview and automated checks. Booking, profile editing and the full visit journey still need native device acceptance testing. The [setup guide](./README.md) describes the current API, account flows and phone connection. Device checks for lock, process death, reinstall and account switching and a test of mail delivery are still required before a patient pilot. The architecture findings below record the original baseline for planning.

## Remaining patient work

The earlier milestones below record the work already delivered. The remaining patient work is grouped into two phases.

| Phase                                     | Scope                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **One · Core patient journey**            | Dedicated Android development and bundled test APKs. Verify that new accounts, booking, fees, visit changes, and records work across mobile and the existing web portals. Provide entry points for browser checkout and video visits. Finish device acceptance with test accounts and sandbox payment credentials. |
| **Two · Native integrations and release** | Integrate and validate native checkout, reconciliation and refunds, and native video with call recovery. Complete messaging, attachments, and notifications. Finish the records viewer, session and privacy review, accessibility, performance, Android and iOS device testing, and signed release rollout.        |

**Phase Two acceptance build.** The combined Android APK includes sandbox invoice checkout and booking advances, recovery by checking the original order, payment history and view-only provider refund status, foreground message refresh with unread replies, verified report sharing, private Android photo attachments, larger PDF previews and opt-in alert handling. See the Android guide for the matrix. Live payment and refund operations, external push credentials, cross-network video, signed store distribution and physical iOS validation remain open.

**Phase Two progress.** The app can open native Razorpay test checkout for an existing invoice and use the shared server verification and reconciliation flow. The Home screen lists active visits eligible for doctor messaging. The Android video pilot joins confirmed visits from the app while the doctor uses the web portal. Physical call acceptance, including cross-network media and iOS, is pending. Release acceptance remains open.

See the [Android testing guide](./ANDROID.md) for installation, replica-set testing, and browser setup.

## How the mobile app fits

```mermaid
flowchart LR
    Native["mobile-patient · Expo"] -->|HTTPS, Bearer after login| API["Express /api/v1"]
    Web["client · Next.js"] --> API
    API -->|Mongoose| DB[("Existing MongoDB")]
    API --> Providers["Mail, document storage, payments"]
    Shared["@healos/shared · validated contracts"] -.-> Native
    Shared -.-> Web
    Shared -.-> API
```

- **Build boundary.** The root [npm workspaces](../package.json) use one lockfile. [Turbo](../turbo.json) builds dependencies before lint, typecheck, dev and build. [Shared](../packages/shared/package.json) exposes compiled `dist`. Add `mobile-patient/` beside `client/` and `server/` and make Metro opt-in so the existing web/API development command stays predictable. Keep native signing and app distribution out of routine monorepo builds.
- **Platform boundary.** Use the [Expo SDK compatibility table](https://docs.expo.dev/versions/latest/) and [workspace-aware Metro defaults](https://docs.expo.dev/guides/monorepos/). Target SDK 58, RN 0.88 and React 19.3. The web app pins React 19.2.4. Check for a single React runtime in each bundle and keep React out of shared contracts. Move [CI](../.github/workflows/ci.yml) from Node 20 to a supported Node 22 patch for full-workspace checks. Keep server and web images independent of mobile builds.
- **API boundary.** [Express](../server/src/app.ts) mounts [domain routes](../server/src/routes/index.ts) at `/api/v1`. `GET /health` sits outside that prefix and reports process liveness even before MongoDB connects. Use it solely for a manual connection check. The [Next.js appointments handler](../client/src/app/api/v1/appointments/route.ts) serves sample data. Mobile must call Express directly. All database access, authorization, pricing, time slots and third-party credentials stay on the server.
- **Reuse boundary.** Keep the web [query key pattern](../client/src/hooks/use-patient-lists.ts) and [visual identity](../client/src/components/brand/heal-os-logo.tsx). The [Axios client](../client/src/lib/api-client.ts), [persisted store](../client/src/store/use-auth-store.ts), NextAuth, DOM downloads and web panels assume a browser. Give native its own session, transport and UI. Add feature folders as screens land, with thin navigation, a single session owner, a cancellable typed transport and in-memory TanStack Query for authenticated reads.

## API behavior at the original baseline

Paths below are relative to `/api/v1`. Validate responses against additive, versioned Zod schemas in `@healos/shared`, starting with auth and next visit. Preserve existing web response shapes during migration.

| Area                 | Evidence and implication                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contracts            | [Shared types](../packages/shared/src/types/index.ts) use lowercase roles and appointment statuses, `_id` and split names. [Auth](../server/src/controllers/auth.controller.ts) returns `{success, token, user}` with `id`, `name` and uppercase roles. Patient lists return `{status, data}`, appointments use named fields. Parse each shape and map errors to safe UI messages. Reconcile password rules and document typed problem responses before sharing validators.                                                                                                                                                                    |
| Identity             | [Auth routes](../server/src/routes/auth.routes.ts) expose login, registration, OTP, recovery and `GET /auth/me`. Unverified login can return 403 with `requiresVerification`. [Bearer verification](../server/src/middleware/auth.middleware.ts) reloads User and checks `tokenVersion`. JWT lifetime defaults to seven days. No refresh or server logout route exists. [Google sync](../client/src/auth.ts) uses a server-held secret. Defer native SSO until the API supports a public client flow.                                                                                                                                          |
| Onboarding           | New accounts start as `USER`. [PUT /onboarding/patient-profile](../server/src/controllers/onboarding.controller.ts) promotes to `PATIENT`. Re-read `/auth/me` before entering patient screens. Reconcile the onboarding `OTHER` gender option with the [profile model](../server/src/models/patient-profile.model.ts) and prevent emergency contact numbers overwriting personal phone numbers. Existing patients edit via `PUT /patient/profile`.                                                                                                                                                                                             |
| Home and medications | [Patient routes](../server/src/routes/patient.routes.ts) require `PATIENT`. [Dashboard](../server/src/controllers/patient.controller.ts) supports `view=overview`, `appointments` and `medications`. These use projections but still return unbounded histories. Even the appointments view reads consultations. A home screen needs a bounded query and a medication screen needs clinician-approved source and recency semantics.                                                                                                                                                                                                            |
| Appointments         | [Routes](../server/src/routes/appointment.routes.ts) verify tokens on discovery, booking, patient list and cancellation. Decide and enforce patient eligibility server-side while preserving legitimate web workflows. [Booking](../server/src/controllers/appointment.controller.ts) assigns the earliest open slot for the doctor and day, creates an invoice separately and can return 409. Display the returned slot in [Asia/Kolkata](../server/src/utils/clinic-date.ts). Cash bookings cannot self-cancel. Online cancellation checks 30 minutes from booking, unlike the [shared constant](../packages/shared/src/constants/index.ts). |
| Records              | `GET /patient/records` combines pending orders and verified reports. Use report IDs and [GET /reports/:id/file](../server/src/controllers/report-file.controller.ts) with the [access policy](../server/src/utils/report-access.ts). It can stream a private local file or return an ImageKit URL. An authenticated lookup alone does not establish private provider storage. Verify object access, expiry, retention and deletion before displaying files.                                                                                                                                                                                    |
| Billing              | `GET /patient/billing` pages invoices and computes totals. Pending online bookings are filtered from normal history. [Payment](../server/src/controllers/payment.controller.ts) checks order ownership, signature and capture. Design recovery for interrupted checkout and confirm actual refund processing before promising a refund.                                                                                                                                                                                                                                                                                                        |
| Messaging            | [Socket.IO](../server/src/socket.ts) reads a browser cookie and checks `id` for user rooms while [JWTs](../server/src/services/auth.service.ts) contain `userId`. Chat currently broadcasts to other sockets and logs message text. Appointment and invoice events also use broad emits. Prioritize server remediation even while mobile uses foreground REST refresh only. [Notifications](../server/src/controllers/notification.controller.ts) need the same recipient filter for a single read update as for listing.                                                                                                                      |

## Delivery sequence

Each step includes the work needed on both sides of the API. Keep changes additive and ship server prerequisites before enabling an app feature.

### 0 · Workspace and connection check

- Register `@healos/mobile-patient`, strict TypeScript, native safe areas, Expo lint and an Android-first startup command. Build a small, accessible connection screen. No login form, external analytics, persistent user state, clinical permissions or automated network requests.
- Set only a public API origin in the workspace. Use HTTPS, with narrowly scoped debug exceptions for the local emulator. Test missing configuration, timeout, malformed response and retry without involving a real account.
- **Exit** — clean lockfile install, Turbo discovery, lint, typecheck and Metro exports for Android and iOS. Separately verify a cold launch on an Android device and an iOS simulator before testing with accounts. Exports alone do not validate native behavior.

### 1 · Contracts and protected sessions

- API first. Add shared schemas and Supertest fixtures for login, `/auth/me`, OTP and error shapes. Enforce short-lived access, revocable per-device sessions, refresh rotation with reuse detection and logout. Invalidate prior sessions on password reset and role changes. Preserve web compatibility through an explicit session contract.
- Check OTP purpose and age in the consuming query and consume atomically. The [OTP model](../server/src/models/otp.model.ts) has a ten-minute TTL, but [MongoDB TTL cleanup can lag](https://www.mongodb.com/docs/manual/core/index-ttl/). Rate-limit attempts by account and network with coordinated counters across replicas.
- Mobile first supports existing verified patients. Keep the access token in memory. Add [SecureStore](https://docs.expo.dev/versions/latest/sdk/securestore/) only for the revocable refresh credential. Serialize refresh, allow one retry for eligible reads and terminate the session on rejection. Reset navigation, cancel requests, discard late responses and clear credentials, private files and query state on logout or account change.
- **Exit** — test expired, revoked, unverified, staff and two different patient accounts, including a switch during a slow request, offline logout, reinstall and process death. No prior patient's data may appear even briefly. Add registration, recovery and onboarding after the profile discrepancies are resolved.

### 2 · First patient pilot

- Add a proposed `GET /patient/next-visit` behind the existing patient guard. Derive identity from the verified user. Return one eligible appointment or null, including only display fields. Respect clinic time, status and pending-payment exclusions. Test midnight, empty results, cancelled visits and two accounts.
- Add a patient-scoped, paginated appointment list and read-only detail. Provide loading, empty, retry, offline and session-expired states. Refresh on visible foreground return and pull-to-refresh. Prevent unbounded retries and background polling.
- **Exit** — synthetic sign-in → next visit → history → logout on both platforms. Meet the privacy and performance checks below before a limited Android pilot.

**Local checks on 13 December 2026.** The authenticated next-visit endpoint handled four batches of 25 concurrent synthetic patients in a disposable MongoDB database with 1,001 visits per patient. The local p95 was 175 ms, the largest response was 224 bytes and the audit collection contained 100 outcomes. A separate index comparison on future visits at 10, 1,000 and 10,000 rows examined one document at each size with the ordered index. These are local measurements. Production query plans, device frame rates, cold starts and the Android and iOS journeys remain release checks.

### 3 · Booking and profile

- Use `GET /appointments/doctors-list` and `/appointments/availability`, then `POST /appointments/book`. Start with pay-at-clinic. Show estimated availability, confirm the allocated time and refresh on conflicts. Explain cancellation eligibility before submission.
- Add durable `Idempotency-Key` handling scoped to principal, operation and request fingerprint. Return the first outcome on replay and reject mismatched payloads. Make appointment and invoice creation atomic on a supported MongoDB topology or provide durable reconciliation. Verify deployed unique indexes. The [slot index](../server/src/models/appointment.model.ts) uses `$ne`, outside the documented [partial filter operators](https://www.mongodb.com/docs/manual/core/index-partial/). Test a supported active-status filter on the target MongoDB version before relying on it.
- **Exit** — concurrent last-slot attempts, network loss after submission and repeated taps produce one consistent booking and bill. Test role, ownership and profile field validation on the API.

**Implementation update.** Mobile booking uses the approved doctor directory, a server-issued retry key and a conditional slot and fee check. The active slot index now enumerates non-cancelled statuses. Local index creation, concurrent bookings and invoice recovery have been tested with MongoDB 8.2.6. Check production indexes and the repair worker before rollout. See [server notes](../server/README.md#mobile-patient-sessions).

### 4 · Records, medications and bills

- Release paginated metadata and read-only billing first. Require verified ownership for each file open. Use authenticated streaming or short-lived, tightly scoped links. Exclude third-party requests from bearer injection. Avoid public downloads, shared storage and disk caches. Add uploads only with file validation, scanning, private storage and cleanup.
- Label medication history accurately. Do not infer current treatment from an old consultation. Require clinical review of terminology, units and stale states. Keep AI features outside this scope pending data-processing review.
- **Exit** — cross-account, unverified, expired and unavailable files stay inaccessible. Test temporary file cleanup after interruption and metadata-only viewing on a low-memory device.

**Implementation update.** The [Records tab](./README.md#records) uses paginated metadata, separate detail reads and authenticated inline previews. The server uses patient-scoped indexes and returns invoice amounts in integer paise. Verify index deployment and private report storage permissions before rollout. Clinical review of labels and units, device memory and native cache checks remain release gates.

### 5 · Higher-risk integrations and rollout

- Gate online payment on native SDK compatibility, sandbox capture, duplicate callbacks, resume after app termination, reconciliation and refund tests. Never accept client totals as authoritative.
- Before messaging or push, authenticate the handshake, derive room membership server-side, check session revocation, remove broad emissions and redact logs. Test unrelated recipients. Send generic opt-in notifications and reauthorize in-app before fetching any detail.
- Stage internal Android builds, a small opt-in pilot and a phased rollout. Exercise the same flows on iOS before widening access. Keep a server-side feature switch, backward-compatible API window and rollback playbook for installed builds. Confirm signing ownership, store identifiers and a supported OS/device matrix before distribution.

**Implementation update.** See the [pilot and rollback playbook](./ROLLOUT.md). The server gates native sessions and authorizes web socket recipients. The app supports on-demand general notices. Native payments, chat and push remain disabled pending provider, recipient and device validation. The internal profile and dual-platform exports are preparation for a pilot. Distribution and device sign-off remain outstanding.

### 6 · Patient interface and feedback

Home prioritizes the next visit, clinic time and arrival instructions. Quick actions open booking, reports, bills and the profile. The booking screen retains the doctor search when returning from date selection. Records use text and icons for each category. See the [patient design guide](./design.md).

**Device checks.** On Android and iOS, verify selection feedback when changing tabs, doctors, dates or record categories. Confirm success feedback only after a booking or profile save succeeds. Repeat with system haptics off. Check large text, keyboard navigation, screen readers, repeated Back during booking and background privacy. Use synthetic data only.

### 7 · Visit changes, messaging, reminders and report previews

- In **Visits**, open a future in-person, pay-at-clinic booking. Request cancellation or a different day at the same time. The original booking stays valid until approval. Withdraw a pending request here. Reception reviews requests under **Token queue** on the web. Approvals require a transaction-capable MongoDB replica set or sharded cluster. A standalone database supports submissions, withdrawals and declines. Approval rechecks the unpaid invoice and, for moves, the current rota, fee, capacity and slot. Paid visits require staff follow-up.
- Open **Message your doctor** on a confirmed or in-progress visit. The approved, assigned doctor replies in the web clinic list. Refresh manually for the latest 30 messages. Production requires a stable, independently generated 32-byte secret in server-only `MOBILE_MESSAGE_KEY` (64 hex characters). Missing production keys disable threads. Development derives a test key from the refresh secret. Message text uses server-side AES-256-GCM encryption. Plan key custody, migration and retention before real use.
- One optional local reminder per device fires about an hour before the visit in clinic time. Replacing or clearing it is manual after a schedule change. Sign-out attempts to clear it. Remote reply alerts default off. They require a native development build, EAS project ID, platform credentials, server `MOBILE_PUSH=on` and a per-session opt-in. The generic Expo delivery request contains no visit or message details. Treat delivery as best effort. Verify provider receipts, token expiry, revocation, permission denial and lock screens on physical devices before enabling a pilot.
- In **Records**, open a verified local report. Express needs Poppler's `pdfinfo` and `pdftoppm` on its PATH. Install with `brew install poppler` on macOS or `poppler-utils` on Linux. CI and the server container include it. Preview one reduced-size page at a time, up to 50 pages and 8 MiB per file. Missing tools, encrypted documents and remote-only files have no PDF preview. Limit renderer resources and isolate it before accepting untrusted files in production. Prescription history remains available under **Medications**.
- Configure `EXPO_PUBLIC_PORTAL_ORIGIN` with the trusted HTTPS **web** origin, separate from Express. Billing and confirmed video appointments open fixed portal pages in the browser. No session, patient, appointment or invoice identifier is passed. Confirm the correct account and sign in separately. Native Razorpay checkout and native video remain outside this build. Keep the payment checks from Phase 5 and exercise browser return, interrupted payments, camera and microphone permissions with test accounts before release.

## Cross-cutting acceptance criteria

**Privacy and security.** Use [OWASP MASVS](https://mas.owasp.org/MASVS/) as a test checklist. Before handling real data, confirm applicable jurisdictions, processing purposes, consent, retention, deletion, access review, incident response and third-party agreements with the responsible owners.

- Keep patient data, search terms, identifiers, tokens and file URLs out of logs, push payloads, analytics, crash reports, deep links and persisted navigation. Inspect [Morgan](../server/src/app.ts) request URLs, [Sentry](../server/src/instrument.ts) scrubbing and [audit events](../server/src/utils/audit.ts) before rollout. Separate protected access auditing from diagnostics. Record actor, resource, action, time and outcome with controlled retention.
- Limit [public Expo variables](https://docs.expo.dev/guides/environment-variables/) to non-secret configuration. Enforce HTTPS and an approved origin for authenticated traffic. Disable caching of protected responses. No offline record store in the pilot. Mask app-switcher previews, lock on inactivity, test screenshots and backups on both platforms, and handle iOS Keychain survival across reinstall.
- Review vendor settings and inspect release-build logs, device storage and backups using synthetic markers. Verify access denial at Express for every protected object. Mobile UI checks only guide navigation.

**Performance and scale.** The following are proposed pilot budgets, to be calibrated on a named mid-range Android device with a release build and representative synthetic histories.

| Measure    | Initial target and test                                                                                                                                                                                                                                   |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cold start | p95 under 3 seconds to an interactive shell over 30 cold runs. Keep the first frame independent of network and lazy-load later features.                                                                                                                  |
| Next visit | One clinical read after session validation, under 10 KB of JSON, p95 API latency under 500 ms at 25 concurrent synthetic users. Measure separately from mobile network latency.                                                                           |
| Long lists | Start at 10 rows per page, virtualize rows and cancel stale loads. Track dropped frames and peak memory during repeated scrolling and account changes.                                                                                                    |
| Database   | Compare explain plans and documents examined at 10, 1,000 and 10,000 rows per patient. Check the existing patient/date index before adding a compound sort index. Track pool wait against the [per-process pool of 10](../server/src/config/database.ts). |

[Records and billing](../server/src/controllers/patient.controller.ts) cap page size at 50. Records still fetch up to offset plus page size from each collection before merging. Billing recomputes aggregates. Use stable cursors with an ID tie-breaker for deep histories, project at the database and measure summary costs separately. Add shared rate limiting and authorized socket fan-out before horizontal scaling. Use a database readiness signal distinct from liveness.

**Verification.** Extend [auth](../server/src/__tests__/auth.test.ts) and [appointment](../server/src/__tests__/appointment.test.ts) coverage with isolated MongoDB fixtures, contract and negative authorization tests. Add native component tests and device journeys for TalkBack, VoiceOver, large text, keyboard and back navigation, slow networks, backgrounding and process death. CI should verify both mobile bundles without signing credentials. Require a device smoke test, reviewed privacy disclosures and a tested rollback before release.
