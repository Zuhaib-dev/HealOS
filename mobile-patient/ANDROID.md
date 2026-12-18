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

The installed app supports Razorpay checkout in **Book a visit** and **Records → Bills**. A compatible server must offer a booking advance or a payable invoice. Native video uses the confirmed visit’s join action. The app offers web links when a native feature is unavailable. Expo Go lacks the native checkout and video modules.

## Test native checkout

Use a local Android build with a development Express server. Set `MOBILE_CHECKOUT=sandbox` with a matching Razorpay test key ID and secret on the server. Use synthetic patients, test invoices and provider test details. Verify the amount before paying. Interrupt checkout before and after payment and reopen the invoice or pending advance. Confirm reconciliation credits a captured payment only once.

To enable real checkout later, deploy the matching Express code before distributing the new app. The production server needs `MOBILE_CHECKOUT=live`, `RAZORPAY_KEY_ID` beginning with `rzp_live_` and its matching `RAZORPAY_KEY_SECRET`. Changing merchant keys also affects web payments. Keep secrets on Express. Leave checkout off until provider testing is complete. The server withholds live checkout from older app versions.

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

Check two-way audio and video, mute, camera off, leaving and rejoining, and whether the phone stops the camera when you background the app. An active foreground video call keeps the phone awake. After a network interruption the app retries up to three times and keeps the last microphone and camera settings. Leaving or backgrounding cancels retries. For tests across separate networks, configure `MOBILE_VIDEO_STUN_URL` and, if needed, a reachable relay using `MOBILE_VIDEO_TURN_URL` and `MOBILE_VIDEO_TURN_SECRET`. The API generates expiring relay credentials. Deploy and verify the relay with synthetic visits before those tests. Hosted calls require `MOBILE_VIDEO=on` and a secure relay. See the [Phase C setup](./PHASE-C.md).

## Run the full patient acceptance pass

Install the combined **HealOS Patient** APK and leave Tailscale on. The test build uses the Mac's configured HTTPS development API. Stop the previous Express process and run the combined pilot command above. Use the seeded synthetic logins. The fixture also creates a paid-at-clinic booking option, a test invoice, and a two-page report.

| Area                 | What to check                                                                                                                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account and privacy  | Sign in, background the app, return, sign out, then sign in as a different test patient. Confirm the first account’s visits, drafts and previews disappear.                                                                                                                     |
| Booking and checkout | Book a pay-at-clinic visit. Then reserve a video or clinic visit with an advance. Check the existing reservation after closing checkout. Complete a Razorpay test payment and confirm that the appointment appears once and the remaining balance reflects the advance.         |
| Bills and refunds    | Pay the synthetic invoice in test mode. Reopen it on mobile and web and compare the balance and payment history. **Check refund status** reads refunds recorded by Razorpay for recent payments. Reception handles initiation.                                                  |
| Video                | Join the synthetic confirmed visit from the phone and **Start video** from the assigned doctor's web consultation. Test both directions, mute, camera off, leaving and rejoining. Keep the first call on the same Wi-Fi.                                                        |
| Messaging            | Open the confirmed visit’s thread. Send a text, attach a verified report, and attach a synthetic JPEG or PNG under 3 MB on Android. Open both attachments from the doctor’s thread. Send a reply from web and check the mobile **New reply** indicator and open-thread refresh. |
| Records              | Open the two-page report, change pages and enlarge a page. The local API needs Poppler on its PATH. Open a prescription when one has been published for the patient.                                                                                                            |
| Visit changes        | Request a change to an upcoming pay-at-clinic visit, then approve it from reception on a replica-set database. Refresh mobile to verify the result.                                                                                                                             |

Visit conversations accept JPEG or PNG attachments. The API checks the selected file, creates a smaller JPEG without the source metadata and encrypts it in the conversation. Files from the system picker are read without making a HealOS cache copy. Verified report attachments refer to existing records. The original PDF stays in Records.

Optional remote notification testing requires an Expo project with Android FCM and iOS APNs configured. Set `EXPO_PUBLIC_EXPO_PROJECT_ID` and `HEALOS_GOOGLE_SERVICES_FILE` for the Android build as described in [Phase C setup](./PHASE-C.md). Start Express with `MOBILE_PUSH=on`, then opt in under **Messages**. Send a doctor reply or publish a synthetic report and verify the phone receives an event-specific alert without clinical details. Matching signing and platform credentials and a native build are required.

This Android APK uses development signing and test payments. Live merchant checkout, provider refund initiation, store signing, an iOS device build, and separate-network video acceptance still require their respective credentials and verification. A reserved slot with no provider order expires after 15 minutes. Once a provider order exists, reconcile that order before releasing the slot or accepting another payment.

## Test the redesigned interface

Install the redesigned APK as an update and use the same development server and test accounts from the acceptance pass. Open Profile from the person icon on the home header. **App feedback → Confirmation sounds** enables the short sound for verified booking, payment and profile actions. Sound starts off. Check the switch with the phone in silent mode, then test haptics, reduced motion, large system text and Android Back. In a video visit, check that the microphone, camera and leave controls still behave as expected.

Use synthetic records to compare the web and app profile after editing. Try simultaneous edits to verify conflict handling. Upload a two-page PDF, search by title and compare previews. Try a malformed file, a file over 5 MB and a second account. Check print, share, cancellation, the Android launcher shortcuts and foreground refresh after publishing a result. Verify AI cancellation sends no request. Review the disclosure before sending synthetic examples.

The layout preview uses synthetic records in React Native Web. Camera, audio routing, touch feedback and idle background handling still need physical-device checks. The APK uses development signing and the same sandbox features as the earlier acceptance build.
