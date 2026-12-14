# Android patient testing

## Install on a Redmi

Build from the repository root with Node, Android Studio and its Android SDK installed.

```sh
npm run apk:android -w @healos/mobile-patient
```

Open `mobile-patient/dist/apk` and transfer the APK privately to the phone, for example using Tailscale Taildrop. On the phone, open the received file and grant the installer permission if prompted. Both APKs use Android development signing.

- **HealOS-Patient.apk** bundles the current app and connects directly to the HTTPS API configured in `mobile-patient/.env.local`. Keep Express, Tailscale and mobile data on. Open the app and use **Check connection**. Metro and Android debugging are optional for this APK.
- **HealOS-Dev.apk** opens a development launcher and supports Fast Refresh with Metro. It installs alongside the bundled APK. If testing over mobile data, use the Mac’s Tailscale IPv4 address and keep both devices online.

```sh
EXPO_PACKAGER_PROXY_URL=http://MAC_TAILSCALE_IP:8081 npm run start:dev -w @healos/mobile-patient
```

Open the QR link in **HealOS Dev**. Keep Metro on the private network. To continue testing in Expo Go, use `npm run start:go -w @healos/mobile-patient`.

## Test the patient journey

1. Register a test patient through mobile. Complete email verification and onboarding. Confirm that visits and records begin empty.
2. Book with a synthetic doctor and check the same appointment and fee on the web. Confirm it from the doctor dashboard. Refresh the mobile visit, then check **Records** after the clinician completes it and publishes a prescription or report.
3. For change approvals, run Express against a local MongoDB replica set. A separate test instance can share the Mac without touching the existing standalone database. In the first terminal, create a fresh data directory and leave MongoDB running.

```sh
mkdir -p tmp/healos-patient-replica
mongod --dbpath tmp/healos-patient-replica --bind_ip 127.0.0.1 --port 27018 --replSet healos-patient-dev
```

In a second terminal, initialize the replica once and wait until it is primary. Then run a single Express instance on port 5001 pointing to it.

```sh
mongosh --port 27018 --eval 'rs.initiate({_id:"healos-patient-dev",members:[{_id:0,host:"127.0.0.1:27018"}]})'
MONGODB_URI='mongodb://127.0.0.1:27018/healos_patient_journey?replicaSet=healos-patient-dev' HEALOS_BIND_HOST=127.0.0.1 PORT=5001 npm run dev:server
```

Register synthetic accounts for that database. Open **Token queue** in the reception web portal to approve a cancellation or date change. Refresh the visit in mobile to check the outcome. The test database uses its own accounts and records.

## Use checkout and video from the patient app

The phone needs a trusted HTTPS address for the **web** portal and another for the Express API. Set `EXPO_PUBLIC_PORTAL_ORIGIN` in the mobile environment and rebuild the bundled APK or restart Metro. Configure `NEXT_PUBLIC_API_URL` for the web client to use that Express API with `/api/v1`. For local development, set Express `DEV_WEB_ORIGIN` to the single trusted HTTPS web origin so browser API requests can pass CORS.

- **Book a visit** opens the web booking form for online checkout and video booking. Use Razorpay test credentials for acceptance.
- **Records → Bills** opens web billing for a balance due.
- **Visit details** opens the web appointments page for a confirmed video visit. Sign in there separately and select **Join call**.

After a browser action, reopen or refresh the mobile screen. Run checkout and a two-person video call on physical devices before marking those journeys verified.

## Test native invoice checkout

Use a Phase Two APK and a development Express instance with `MOBILE_CHECKOUT=sandbox`, a Razorpay test key ID, and its matching server-side secret. Keep the secret in the server environment. The mobile endpoint is disabled by default and unavailable in production. It accepts only invoices of the verified, onboarded patient using that session.

Open **Records → Bills**, choose an unpaid invoice, then select **Pay invoice in test mode**. Complete checkout with Razorpay test payment details and confirm that the balance changes after Express verifies the capture. Repeat after cancelling checkout and after closing the app before verification. Reopen the same invoice to let Express reconcile a captured payment before presenting checkout again. Use synthetic accounts and invoices for this test.

## Test an in-app video visit

Build or install the Android APK with native WebRTC. Start the local API from the repository root with both pilot features enabled if you also want to test invoices.

```sh
MOBILE_VIDEO=pilot MOBILE_CHECKOUT=sandbox npm run dev:server:local
```

For local devices using the default development database, generate a confirmed video visit with fresh synthetic patient and doctor accounts. Store the generated credentials locally.

```sh
npm run seed:mobile-video -w @healos/server
npm run dev:client
```

Use separate terminals and keep the web portal and Express running. Sign in as the synthetic doctor on the Mac at `http://localhost:3000`. In the clinic list, choose the synthetic visit, select **Start consultation**, then **Start video**. Sign in as the synthetic patient on the Redmi, open the same visit, and select **Join video visit**. Allow camera and microphone access on both devices. For the first call, connect the Mac and Redmi to the same Wi-Fi and keep Tailscale enabled for access to the API.

Check two-way audio and video, mute, camera off, leaving and rejoining, and whether the phone stops the camera when you background the app. The pilot uses foreground calls, with manual rejoin after a disconnect. For tests across separate networks, configure `MOBILE_VIDEO_STUN_URL` and, if needed, a reachable relay using `MOBILE_VIDEO_TURN_URL` and `MOBILE_VIDEO_TURN_SECRET`. The API generates expiring relay credentials. Deploy and verify the relay with synthetic visits before those tests. The in-app path is disabled in production.

## Run the full patient acceptance pass

Install the combined **HealOS Patient** APK and leave Tailscale on. The test build uses the Mac's configured HTTPS development API. Stop the previous Express process and run the combined pilot command above. Use the seeded synthetic logins. The fixture also creates a paid-at-clinic booking option, a test invoice, and a two-page report.

| Area                 | What to check                                                                                                                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account and privacy  | Sign in, background the app, return, sign out, then sign in as a different test patient. Confirm the first account’s visits, drafts and previews disappear.                                                                                                                     |
| Booking and checkout | Book a pay-at-clinic visit. Then reserve a video or clinic visit with an advance. Check the existing reservation after closing checkout. Complete a Razorpay test payment and confirm that the appointment appears once and the remaining balance reflects the advance.         |
| Bills and refunds    | Pay the synthetic invoice in test mode. Reopen it on mobile and web and compare the balance and payment history. **Check test refund status** reads refunds recorded by Razorpay for recent payments. Reception handles initiation.                                             |
| Video                | Join the synthetic confirmed visit from the phone and **Start video** from the assigned doctor's web consultation. Test both directions, mute, camera off, leaving and rejoining. Keep the first call on the same Wi-Fi.                                                        |
| Messaging            | Open the confirmed visit’s thread. Send a text, attach a verified report, and attach a synthetic JPEG or PNG under 3 MB on Android. Open both attachments from the doctor’s thread. Send a reply from web and check the mobile **New reply** indicator and open-thread refresh. |
| Records              | Open the two-page report, change pages and enlarge a page. The local API needs Poppler on its PATH. Open a prescription when one has been published for the patient.                                                                                                            |
| Visit changes        | Request a change to an upcoming pay-at-clinic visit, then approve it from reception on a replica-set database. Refresh mobile to verify the result.                                                                                                                             |

Raw uploads in this build are JPEG or PNG attachments for existing visit conversations. The API checks the selected file, creates a smaller JPEG without the source metadata and encrypts it in the conversation. Files from the system picker are read without making a HealOS cache copy. Verified report attachments refer to existing records. The original PDF stays in Records.

Optional remote notification testing requires an Expo project with Android FCM and iOS APNs configured. Set `EXPO_PUBLIC_EXPO_PROJECT_ID` for a locally built app when EAS does not supply a project ID. Start Express with `MOBILE_PUSH=on`, then opt in under **Messages**. Send a doctor reply or publish a synthetic report and verify the phone receives a generic alert. Matching signing and platform credentials and a native build are required.

This Android APK uses development signing and test payments. Live merchant checkout, provider refund initiation, store signing, an iOS device build, and separate-network video acceptance still require their respective credentials and verification. A reserved slot with no provider order expires after 15 minutes. Once a provider order exists, reconcile that order before releasing the slot or accepting another payment.

## Test the redesigned interface

Install the redesigned APK as an update and use the same development server and test accounts from the acceptance pass. Open Profile from the person icon on the home header. **App feedback → Confirmation sounds** enables the short sound for verified booking, payment and profile actions. Sound starts off. Check the switch with the phone in silent mode, then test haptics, reduced motion, large system text and Android Back. In a video visit, check that the microphone, camera and leave controls still behave as expected.

The layout preview uses synthetic records in React Native Web. Camera, audio routing, touch feedback and idle background handling still need physical-device checks. The APK uses development signing and the same sandbox features as the earlier acceptance build.
