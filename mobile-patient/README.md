# HealOS Patient Mobile

This Android-first Expo app shares patient accounts and records with the web portal through Express and MongoDB. See the [Android testing guide](./ANDROID.md) for checkout, video and verification with synthetic accounts. Test the server and app together before rollout.

See [Phase C private setup](./PHASE-C.md) for Google sign-in, Firebase notifications, checkout recovery and video relay testing.

## Health and privacy

Open **Vitals** for recent readings, pending tests and recommended follow-ups. When the app is active, authenticated Socket.IO events signal changes without carrying clinical data. The app fetches updates through the same scoped API. Pull to refresh if the connection drops.

Optional AI actions use the server’s Gemini integration. Express needs `GEMINI_API_KEY` and can override the default model with `GEMINI_MODEL`. Review provider configuration and data handling before use with real records. Each request asks for confirmation. Depending on the action, Gemini receives a profile draft, recent measurements or report data. For a report without structured results or findings this can include the full file. Follow-up questions include the previous exchange. AI output stays in the current view unless the patient chooses to save a profile draft.

## Hospital notices

On Home, scroll below your next visit and tap **Check notices**. Tap a date to open the announcement. **Close notices** clears the local view. The app requests general hospital and patient announcements only. It keeps notification text out of device storage. No push service is required.

## Records

Choose **Records** to browse completed consultations, prescription history, verified reports and invoices. Each page has at most ten entries. Pull down to refresh. Open an entry for details, then use Back to return to that page. Prescription dates describe when the record was created. Confirm current treatment with the clinician.

Use **Results → Add a report** to upload a PDF, JPEG or PNG up to 5 MB. Images are re-encoded and PDFs must be unencrypted with at most 50 pages. Uploaded content is excluded from ordinary MongoDB query results and served through authenticated file routes. The app loads previews one page at a time. PDF preview requires Poppler on the Express host. Explicit export uses a temporary private file and the system share sheet. Exported copies are controlled by the destination app.

**Visit notes** includes printable consultation summaries. **Medicines** offers a personal checklist that resets each clinic day. Each mark belongs to one prescription and medicine. **Bills** shows the portal balance, insurance and annual payments with invoice printing and native checkout where enabled.

For device acceptance, use synthetic data. Check navigation and memory on a low-memory Android device, background the app during a preview request, then sign out and switch accounts. Confirm the old image disappears, no file appears in shared storage and native caches retain no patient data. Repeat on iOS before release.

## Android APK and device testing

See the [Android testing guide](./ANDROID.md) for the bundled APK, Fast Refresh, and native checkout and video setup.

For the public app, use the [HealOS install page](https://healos-theta.vercel.app/install) or [GitHub Releases](https://github.com/Zuhaib-dev/HealOS/releases/latest). It uses the same hosted API and accounts as the web portal. The public package is `com.healos.patient`.

Run `npm run apk:android:public -w @healos/mobile-patient` on the release machine. The build uses the certificate in `~/.healos-android-signing/patient-release.p12` and reads its password from `patient-release-password.txt` in that directory. Back up the key in private storage and reuse it for future updates. Increase `versionCode` before signing the next update. Upload the signed file as `HealOS-Patient-Android.apk` and mark the release as the latest to update the website download link.

On the hosted Express service, `MOBILE_ACCESS=all` allows verified patient accounts and eligible accounts completing patient onboarding to sign in. Scope checks still apply on every patient request. Native hosted video requires `MOBILE_VIDEO=on`, a `turns:` URL in `MOBILE_VIDEO_TURN_URL`, and a matching `MOBILE_VIDEO_TURN_SECRET`. Patients can continue to use the web portal for online checkout and video when those native features are unavailable.

## Run from the repository root

Use Node 22.13+ on 22.x, 24.3+ on 24.x or 26+ with npm 10+. On a fresh checkout run `npm ci` once at the root. Use the root lockfile and the workspace scripts. Turbo builds the shared contracts for development.

Use synthetic accounts and a local MongoDB instance. Run each command in its own terminal. The web client is optional when working on mobile.

```sh
npm run dev:server:local
npm run dev:mobile
npm run dev:client
```

The local server command binds Express to `127.0.0.1:5001` and selects `healos_mobile_development` on local MongoDB. Other databases have separate accounts. Use `npm run dev:server` for the API configured in your server environment. Avoid starting both servers on the same port.

If a subfolder reports `ERR_PNPM_FETCH_404` for `@healos/shared`, switch to the repository root and use npm. The package lives in `packages/shared` and is linked by npm workspaces. If dependencies are missing, stop dev servers before running `npm ci` at the root.

## Connect a phone to Express

Expo Go downloads the app from Metro on port 8081. The phone needs a second connection to Express on port 5001. Android wireless debugging can forward this port without a cable.

1. Put the Mac and phone on the same trusted Wi-Fi. On the phone, search Settings for **Wireless debugging**, turn it on and open its settings. This requires [Android developer options](https://developer.android.com/tools/adb#connect-to-a-device-over-wi-fi).
2. If the phone is already connected in Android Studio, skip pairing. Otherwise choose **Pair Devices Using Wi-Fi** from the Android Studio device menu. On the phone select **Pair device with QR code** and scan the Android Studio QR code. Wait for the device to appear as connected. Close any running emulators so only one device is present.
3. Start Express and Metro as described above. Leave `EXPO_PUBLIC_API_ORIGIN` unset. In a third terminal at the repository root, run the command below. It checks the local API, sets up `adb reverse tcp:5001 tcp:5001` if missing and requests the anonymous health endpoint from the phone.

```sh
npm run mobile:connect
```

4. Open [Expo Go](https://expo.dev/go) for SDK 58 and scan the **Metro QR code** from the mobile terminal. Open **Check connection** on the sign-in screen and tap the button to test. When you see **The HealOS server responded**, return to sign-in.
5. If the connection drops after sleeping, changing networks or restarting, reconnect the device in Android Studio and repeat step 3. Only start services that are stopped. When done, remove the forwarding with `"$HOME/Library/Android/sdk/platform-tools/adb" reverse --remove tcp:5001` and turn off debugging.

Health only confirms that Express responded. Sign-in also needs MongoDB and an account in the selected database. Registration and recovery require a server-side provider (Gmail API, Resend or SMTP). Never use real patient details in this setup.

| Target                                                                       | Express origin                                                      |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Android with wireless or USB debugging and reverse forwarding, iOS simulator | Debug default `http://127.0.0.1:5001`                               |
| Android Studio emulator                                                      | Set `EXPO_PUBLIC_API_ORIGIN=http://10.0.2.2:5001` in debug          |
| Phone without debugging or any release build                                 | Set `EXPO_PUBLIC_API_ORIGIN` to an approved, reachable HTTPS origin |

For an override, copy [the example](./.env.example) to `mobile-patient/.env.local`. Supply the origin alone, without credentials, paths, queries or fragments. Plain HTTP to a LAN address is rejected. Release builds require HTTPS. Expo embeds [public variables](https://docs.expo.dev/guides/environment-variables/) in the app. Keep database URLs, provider keys and server secrets out of this workspace.

## Account and privacy behavior

- Sign in with a verified patient account, or create an account using a test mailbox. Verification and password reset codes are single-use, purpose-bound and valid for ten minutes. Request a fresh code if the server was upgraded while verification was pending.
- A verified `USER` can become a `PATIENT` by entering a date of birth. Emergency contact name and phone are an optional pair. Staff accounts cannot open patient sessions. The app only receives an account ID, role, verification flag and profile completion flag with its credentials.
- Express issues ten-minute access tokens and rotates a separate refresh token. A sign-in expires after 30 days by default (`MOBILE_SESSION_DAYS`). Use distinct, randomly generated `JWT_SECRET` and `JWT_REFRESH_SECRET` values on the server. Reuse of a rotated token revokes that sign-in. Password reset revokes all sessions for that account.
- The app keeps credentials in memory by default. **Remember me** stores only the refresh token and API origin in SecureStore and requires device authentication to return. Avoid this option on shared phones. After five minutes idle, the app locks a remembered session or signs out. Offline sign-out clears local access, but server revocation requires connectivity. A disconnected session can remain valid until expiration or revocation.
- Native routes use `POST /api/v1/auth/mobile/{register,verify-otp,login,reset-password,refresh,logout}`. Resend and forgot-password share the web endpoints. Mobile access covers `GET /api/v1/auth/me`, `PUT /api/v1/onboarding/patient-profile` and the visit, booking and profile operations below. Onboarding replaces the credentials and rechecks the account. See the [shared schemas](../packages/shared/src/patient-auth.ts).

## Patient visits

After onboarding, **Home** shows the next appointment or an empty state. **Upcoming** lists future pending and confirmed slots in clinic time, including the current minute. **History** lists past and closed appointments in reverse order. Both lists exclude pending online payments. Select **View details** for the visit type, arrival time and queue number when available. The phone uses the clinic date and time (India, IST) regardless of its own time zone.

| Express read under `/api/v1/patient`                 | Result                                                                                   |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `GET /next-visit`                                    | One visit or `null`                                                                      |
| `GET /appointments?view=upcoming` or `?view=history` | Up to 10 visits and an optional continuation cursor                                      |
| `GET /appointments/:id`                              | One owned appointment, with the same unavailable response for missing and unowned visits |

Use **Load more visits** for older pages. Pull down or tap **Refresh** to check for changes. The app clears visible rows when backgrounded and requests fresh data on return or unlock. It does not store appointments on disk or poll in the background. A network failure allows a manual retry. Losing session access returns to sign-in.

For device verification, use synthetic accounts with different schedules. Check an empty schedule, a future appointment, read-only details, a second history page, Android back, offline retry, screen lock and sign-out followed by a different account. Confirm that no prior rows reappear. Repeat on iOS and with large fonts and screen readers before a pilot.

## Booking and profile

From **Home**, choose **Book a visit**, search by name or specialty and select a date in clinic time. The estimate comes from Express. Review the amount and visit time before submitting. If either changes, the app reloads availability for confirmation. A successful booking shows the assigned time and arrival time. Choose pay-at-clinic or an available online advance for a clinic or video visit. Request eligible visit changes from **Visit details**.

For a lost response use **Retry same booking** on the same screen. If the app was closed, check **Upcoming** before starting another booking. The app keeps form contents and the retry key in memory only.

Use **My profile** to review and update your health details, allergies, address, bio and emergency contact. Enter both contact fields or clear both. The server checks the profile version and asks for a reload if the record has changed. Separate personal phone details are unaffected.

## Verify

```sh
npm run build -w @healos/shared
npm run lint
npm run typecheck
npm test -w @healos/mobile-patient
MONGOMS_VERSION=8.2.6 npm test -w @healos/server -- --runInBand
npm run export -w @healos/mobile-patient
```

Server tests use disposable MongoDB and mocked email. Expo exports both native bundles into the ignored `dist/` directory. Before a pilot, exercise cold start, background cover, device lock, force-stop, reinstall, account switching and sign-out offline on actual devices with synthetic data. Verify real delivery with a test mailbox. [Face ID requires an iOS development build](https://docs.expo.dev/versions/latest/sdk/local-authentication/). Native identifiers ending in `.dev` are provisional.

### Private preview 0.4.0-preview.5

Use the updated Express server with `MOBILE_PUSH=on`. Sign in on the signed preview, turn on alerts under Profile and check the **HealOS care alerts** channel in Android notification settings. The phone controls the final sound and vibration. Existing enrolled sessions switch channels when they open the updated app.

- Send a synthetic doctor reply. Verify that the alert identifies the event without showing the message, and that tapping it opens Messages after authentication. Repeat with a report and a payment. Check foreground, background and closed launches.
- Open the bell to read or mark alerts. The inbox lists the most recent 50 items and expires items after 60 days. Overnight suppression applies to server push from 10 pm to 7 am India time. The daily medicine reminder runs locally in device time. Sign out to clear device reminders.
- Confirm a visit about an hour ahead. The server checks every minute for confirmed visits starting in 56–60 minutes. Automatic alerts replace the one-time local appointment reminder. Daily medicine reminders remain separate.
- Under Admin → Broadcast, test a scheduled patient announcement. The mobile worker selects active enrolled sessions at dispatch. Broadcast text stays inside the authenticated app. Test a specific recipient and a doctor-only broadcast with separate accounts.
- Opt in to offers on the bell screen before sending an offer to Patients. Offers only go to opted-in mobile sessions. An optional ₹1–1,000 discount lasts seven days from publication and must be smaller than the consultation fee. Select it when booking. The reservation consumes the discount once, including if cancelled later. Check the resulting invoice and verify that another account cannot redeem it.
