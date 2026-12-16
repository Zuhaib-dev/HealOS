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
