# Patient pilot and rollback

## Start with synthetic accounts

1. Deploy Express and the matching web client together. Set `CLIENT_URL` to the exact web origin. Verify `GET /ready` returns 200 for a connected database. `GET /health` checks process liveness. Keep one realtime server for the pilot. Delivery uses local room membership and database checks. Multiple instances need a shared authorized delivery mechanism.
2. Set `MOBILE_ACCESS=pilot` and `MOBILE_PILOT_IDS` to comma-separated, approved MongoDB user IDs in the **server environment only**. Restart all API processes. An empty list admits nobody. Production defaults to `off`, development and tests to `all`. The pilot uses existing verified accounts. Shared registration, recovery and verification can still affect accounts. An allowlist restricts mobile session access.
3. Test an included and excluded account. The excluded account must receive HTTP 503 at login, refresh and mobile-authenticated reads and writes. Check the same web account still works. Verify calls connect only for the assigned doctor and patient of a confirmed or in-progress teleconsultation. Old chat clients cannot send messages. Role changes disconnect old sockets and may require signing in again.
4. From a clean npm workspace, run the following with the approved HTTPS origin supplied by the release environment.

```sh
npm ci
npm run build -w @healos/shared
npm test -w @healos/mobile-patient
npm run stage:internal -w @healos/mobile-patient
```

The staging script checks the explicit `EXPO_PUBLIC_API_ORIGIN`, development identifiers, blocked Android permissions and backup setting and exports both bundles. Confirm the origin belongs to the intended environment. [The internal build profile](./eas.json) targets an Android APK and iOS Simulator. Configure the same origin in the build environment. Check the archive excludes server secrets, local environments, private uploads and signing material before using any external build service. Confirm the signing owner and identifiers before distribution. Inspect the merged APK manifest for storage, photo access and overlay permissions after every SDK upgrade. Never ship a debug key or simulator artifact to patients.

## Release gates

- Verify fresh install, upgrades from the previous build, app termination, background lock, logout, revoked credentials, denied permissions, slow connections and notice dismissal. Test TalkBack and large text on the Redmi and a lower-memory Android phone. Record OS, RAM, build ID, launch timings and failures without identifiers. Repeat with VoiceOver on physical iOS before widening access.
- Keep the current and immediately preceding pilot builds on the existing v1 contracts throughout rollout and rollback. Use synthetic traffic to test both builds before retiring a route. Announcements show the latest ten general notices after a tap. Push notifications are optional and use generic text.
- Native checkout defaults to off. See the [Android guide](./ANDROID.md) for separate sandbox and live configuration. The simulated web tests cover duplicate invoice callbacks, interrupted callbacks, rejected captures and existing refunds. Before opening native checkout, verify SDK compatibility and run provider sandbox tests for capture, termination, reconciliation, concurrent callbacks, partial and full refunds, and post-settlement reversals. A refund flag on a pending capture blocks automatic credit. No automatic refund processing is enabled.
- Complete clinical, privacy, backup and device cache reviews. Enroll a small consenting cohort by server ID, expand in reviewed batches and use `all` only after explicit release approval. Stop expansion for any wrong recipient, unexpected charge, persistent login failure or protected data in diagnostics.

## Pause or roll back

1. Set `MOBILE_ACCESS=off` and restart or roll every API process. Verify an existing bearer token, a fresh sign-in and refresh return 503. Confirm mobile logout still returns 204 with the database available. Recheck web login and billing.
2. A pause blocks subsequent API requests. It does not erase already rendered data, cancel in-flight writes or revoke every refresh token. For an incident follow the session revocation and incident response procedure. Reconcile pending bookings and payments before retrying. Never include raw tokens or patient details in incident logs.
3. Keep the gate deployed. Restore the last tested compatible client while retaining the v1 API and socket protections. Avoid rolling back to a server that ignores the switch. Reopen with `pilot` and one synthetic account first. Repeat the access and rollback checks before restoring the cohort.

## Android production checks after Preview 4

The private package remains separate. For the public package register `com.healos.patient` in Firebase and add the release certificate fingerprints verified against the previous local public APK.

- SHA-1 `DF:E0:B3:AB:07:47:B4:A8:BB:F5:2C:B2:2B:06:1F:5C:0A:89:E8:34`
- SHA-256 `09:63:57:8E:CA:CA:96:7B:16:B9:A4:73:CD:A8:03:05:CA:6E:5B:99:2C:03:1C:BE:FE:64:8B:ED:09:63:AE:DC`

Configure the Android OAuth client for this package and certificate. Keep the web client ID aligned with Express. Register FCM v1 for the public package in Expo. Keep private keys out of the repository and app environment. Export `EXPO_PUBLIC_EXPO_PROJECT_ID`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` and `HEALOS_GOOGLE_SERVICES_FILE` (absolute path to the public Android Firebase client JSON) in the release shell. The build disables dotenv loading.

Run `HEALOS_CHECK_ONLY=1 npm run apk:android:public -w @healos/mobile-patient` before a release. This checks local files and declared identifiers. Firebase client downloads may omit OAuth entries. Verify OAuth in the console and test a signed installation. The checks cannot confirm hosted FCM, TURN, merchant settings or provider access. Verify the resulting package against the previously distributed APK before replacing the GitHub asset.

Leave `MOBILE_ANDROID_MIN_BUILD` and `MOBILE_ANDROID_LATEST_BUILD` at their default of 1 until an upgrade is downloadable. Set latest to the published Android version code, then raise minimum only when required. Minimum must never exceed latest. The public client checks once at launch and continues if the service is unavailable. Existing apps without this check cannot be forced to upgrade with it. Use the server access switch for an emergency pause.

### Operational checks

- The authenticated inbox retains alerts when push fails. Explicit Expo 429 and 5xx responses and rate-limited tickets retry on the original registration up to three times within 15 minutes. Ambiguous network timeouts are not replayed. Check server logs for rejected tickets, unconfirmed retries and exhausted attempts.
- React render failures send only the numeric build and a fixed category. These signals are rate limited, unauthenticated and best effort. They do not measure native crashes. Check process logs and native crash diagnostics separately.
- Test sign-out during an interrupted read, disabling permission, changing accounts and switching from a local appointment reminder to automatic alerts. Check that medicine reminders remain independent.
- Preview 4 does not need any new Render variables. Verify database readiness, replica set transactions, PDF rendering, storage persistence, restore procedures, mail delivery and cross-network video on the intended production infrastructure before rollout.
