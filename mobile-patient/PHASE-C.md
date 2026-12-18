# Phase C · private Redmi setup

The installed preview 1 stays as it is. Preview 2 needs a fresh native build. Keep Render, Vercel, the public APK and GitHub Releases unchanged during this test. Use synthetic patients, a dedicated Google test identity and test payments only. The steps below can be done independently.

## 1. Register the test app for Google sign-in

Open [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients) in the project used by the HealOS web portal. Check whether an Android client already exists for the package and signing certificate. Add it if missing. Use the preview row first. If you create the Android app through Firebase, check for an existing OAuth client before adding another.

| Build                          | Android package              | Signing certificate SHA-1 on the original build Mac           |
| ------------------------------ | ---------------------------- | ------------------------------------------------------------- |
| Private Redmi                  | `com.healos.patient.preview` | `C7:CC:06:92:19:0F:D3:98:06:FC:99:E3:1C:45:CA:A9:96:4D:69:6C` |
| Existing public APK, for later | `com.healos.patient`         | `DF:E0:B3:AB:07:47:B4:A8:BB:F5:2C:B2:2B:06:1F:5C:0A:89:E8:34` |

These are public fingerprints from the signed APKs. Other signing keys, including Play signing, need their own fingerprints. Keep the private signing files on the Mac. If Google lists the app as testing, add the dedicated Google test account under Audience.

Copy the **web client ID** already used by `AUTH_GOOGLE_ID` in `client/.env.local` into the two settings below. It ends in `.apps.googleusercontent.com`. Keep the Google secret and the web sync secret out of the app. Express checks the signed ID token and its audience following [Google's server verification guide](https://developers.google.com/identity/sign-in/web/backend-auth).

| File                                | Setting                                                 |
| ----------------------------------- | ------------------------------------------------------- |
| `server/.env`                       | `MOBILE_GOOGLE_WEB_CLIENT_ID=<web client ID>`           |
| `mobile-patient/.env.preview.local` | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=<same web client ID>` |

Create the ignored preview file if needed. Keep the private HTTPS API origin in `mobile-patient/.env.local`. Native sign-in is hidden without a client ID or in Expo Go. An iOS build additionally needs its own `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` matching the bundle ID. See [Expo's native Google setup](https://docs.expo.dev/guides/google-authentication/).

## 2. Connect private notifications

1. In [Firebase Console](https://console.firebase.google.com/), add the preview Android package in the same Google project. Download its Android client configuration. Save it as `mobile-patient/google-services.preview.json`.
2. In [Expo](https://expo.dev/), create or select the HealOS Patient project. Copy its project UUID. Configure FCM v1 for the **preview** application identifier using [Expo's Firebase credentials guide](https://docs.expo.dev/push-notifications/fcm-credentials/). The Firebase service account key belongs in Expo's credentials dashboard. Keep it outside the repository. Never use that key as the Android client configuration.
3. Add these two lines together to `mobile-patient/.env.preview.local`. Omit both to test without remote push.

```dotenv
EXPO_PUBLIC_EXPO_PROJECT_ID=<Expo project UUID>
HEALOS_GOOGLE_SERVICES_FILE=./google-services.preview.json
```

4. Set `MOBILE_PUSH=on` in `server/.env`. If Expo push security is enabled, also set `EXPO_ACCESS_TOKEN` there. Keep this token server-side. Delivery tickets are checked after about 15 minutes and expire within a day. An invalid registration is removed only if it still matches the same session. See [Expo's delivery receipt guide](https://docs.expo.dev/push-notifications/sending-notifications/).

## 3. Keep checkout in test mode

Use the existing Razorpay test keys on local Express. Leave Render and the web merchant keys unchanged. Follow [Razorpay test payment instructions](https://razorpay.com/docs/payments/payments/test-card-details/). Native checkout is unavailable in the private APK if Express offers live mode. The app can read refund status. Refund initiation stays with the merchant.

## 4. Test video across networks

The first call can use the same Wi-Fi with `MOBILE_VIDEO=pilot`. For a network handoff test, choose a TURN relay supporting time-limited HMAC credentials with a shared secret. Put the following values in `server/.env` only. Replace the placeholders with the relay's actual values. The secret must match the relay configuration.

```dotenv
MOBILE_VIDEO_TURN_URL=turns:relay.example.com:5349?transport=tcp
MOBILE_VIDEO_TURN_SECRET=<shared relay secret, at least 16 characters>
```

The assigned doctor on the web portal and the native patient each receive a temporary credential after Express checks access to the visit. No new public web environment variables are needed. Hosted native video later requires `MOBILE_VIDEO=on` with a secure TURN URL. Use the local web portal for now.

## 5. Build and test after setup

Restart the local services using the [Redmi guide](./REDMI-TEST.md#restart-after-closing-the-local-servers). From the HMS root on the original build Mac, build the private update when ready.

```sh
npm run apk:android:preview -w @healos/mobile-patient
```

Install `mobile-patient/dist/apk/HealOS-Test-0.4.0-preview.3-arm64.apk` over **HealOS Test**. Keep Tailscale on and the Mac awake. No public release is needed.

- **Google** — Cancel the chooser, then use a dedicated test Gmail account. New accounts enter onboarding. A patient who previously used only email must sign in first and select **My profile → Link Google sign-in** with the same email. Try a different email and expect rejection. Sign out and try **Continue with Google**. Seeded `.example.test` accounts have no Google identity.
- **Push** — Sign in with the populated synthetic patient. Under **My profile** enable alerts, grant permission and background the app. Have the test doctor send a reply. Expect “New message” and check the Android channel sound. See the [inbox and offer checks](./README.md#private-preview-040-preview3). Confirm that message details stay hidden. Disable alerts and send a new reply. Check a different patient after signing out.
- **Payments** — Check an unpaid bill before paying. The status action must leave checkout closed. Try a failed payment, then a successful sandbox payment. Interrupt a checkout and reopen the original bill or booking advance. Check the status and compare the balance with the portal. Confirm one credit. If money appears debited, stop and reconcile before retrying.
- **Video** — Keep a call connected for over five minutes. Mute, disable the camera and switch the Redmi from Wi-Fi to mobile data. Check recovery with both controls still off. After three failed retries expect manual rejoin. Leaving or backgrounding must stop capture and retries.

A successful build confirms packaging only. Record the provider results on the Redmi before enabling live checkout, remote alerts or hosted video for patients.
