# HealOS Test on Redmi

This private, ARM64 Android build uses the Mac’s test database. The launcher says **HealOS Test** and the sign-in screen says **Private test**. The installed public app and its saved login stay separate. Only use synthetic data. Leave the Render and GitHub releases alone.

For preview 5, follow [Phase C setup](./PHASE-C.md) before building to include Google and remote notifications. The previous preview 1 APK remains usable for the original checks.

## Install and connect

1. Keep the Mac awake and connect both devices to the same Tailscale account. The Redmi can use mobile data. If a custom Private DNS setting prevents the Mac’s name from resolving, switch it to Automatic for this test.
2. On the Mac, open `mobile-patient/dist/apk`. Send only `HealOS-Test-0.4.0-preview.5-arm64.apk` and the optional synthetic `tmp/redmi-preview/Example.pdf` to your Redmi using [Taildrop](https://tailscale.com/kb/1106/taildrop) or another private transfer. Keep the login file on the Mac.
3. Open the APK on the Redmi. If prompted, allow installation for the file-opening app, then revoke that permission after installation. Leave Play Protect enabled. No Expo Go, USB debugging, Android Studio or Metro is required.
4. Open **HealOS Test → Check connection**, then press **Check connection** again. Expect **The HealOS server responded**. Open `tmp/redmi-preview/logins.txt` on the Mac for the local patient, empty patient and doctor logins. These accounts are already verified. Their example.test addresses cannot receive email.
5. Use [the Mac web portal](http://localhost:3000/login) to compare patient data. Use a separate private browser window to sign in as the test doctor. Use the doctor name and visit date in the login file.

## Acceptance checklist

| Check            | Steps and expected result                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First launch     | Open the app cold. Check the logo, splash, readable labels and Android Back. Long-press the icon on a compatible launcher to see the developer and updates shortcuts. The updates link points to the public release.                                                                                                                                                                                                   |
| Account          | Sign in as the populated patient. Check the greeting and upcoming visit. Change your synthetic bio, save and reload on web. Try a future birth date and only one emergency contact field. Both should be rejected.                                                                                                                                                                                                     |
| Vitals           | Open **Vitals**. Look for three readings, a pending test and a recommended follow-up. Pull to refresh.                                                                                                                                                                                                                                                                                                                 |
| Results          | Open **Records → Results**. Search for “two-page”. Check Sample A, the lab range and flag. Preview both pages and enlarge one. Only export synthetic files.                                                                                                                                                                                                                                                            |
| Upload           | Tap **Add a report**, select the example PDF and use a new title. Find it in the app and on web. Repeat with a synthetic JPEG or PNG. Cancel once and try a file over 5 MB. No rejected file should appear.                                                                                                                                                                                                            |
| AI               | Cancel an AI prompt first. With a synthetic report only, select **Explain my results → Send once**, then ask a follow-up. Test the vitals summary and bio draft too. Each confirmed request can share the selected information with Gemini. Never use real patient data.                                                                                                                                               |
| Prescriptions    | Check **Visit notes** and print or save a synthetic summary. In **Medicines**, mark the example item, reopen it and undo the mark.                                                                                                                                                                                                                                                                                     |
| Billing          | Start with the ₹100 test invoice under **Records → Bills**. Check the balance on web. Print or save the invoice. Cancel checkout, check the previous payment and verify the balance before retrying.                                                                                                                                                                                                                   |
| Sandbox checkout | Only proceed if the screen explicitly says **Razorpay test mode**. Use [Razorpay test card details](https://razorpay.com/docs/payments/payments/test-card-details/). Select failure first, then success. Never enter a real card, UPI PIN or bank OTP. Reopen the bill and compare the balance and payment history on web. Expect one credit. If payment is uncertain, check the previous payment before paying again. |
| Booking          | Select **Book a visit** and search for the assigned test doctor. Choose a future date and **Pay at clinic**. Check the appointment in **Visits** and on web. Request a date change or cancellation and withdraw it. Try a different future date with a ₹50 test advance. After interruption, reopen **Book a visit** to check the existing reservation.                                                                |
| Messages         | Open the confirmed visit and tap **Message your doctor**. Send synthetic text, a photo and a report. Reply from the doctor's web account. Check the active conversation and the new reply indicator.                                                                                                                                                                                                                   |
| Video            | For the first call, use the same Wi-Fi or hotspot and leave Tailscale connected. On the Mac, open the assigned doctor's clinic list for the fixture date, select the visit, then **Start consultation → Start video**. On the Redmi open the confirmed video visit and tap **Join video visit**. Check both directions, speaker, mute, camera, leaving and rejoining.                                                  |
| Privacy          | Enable **Remember me** with device authentication configured. Background and reopen the app. Check the task switcher cover and device unlock. Wait five minutes idle. Sign out, then use the empty patient. No report, profile, draft or invoice from the previous account should appear.                                                                                                                              |
| Resilience       | Disconnect mobile data or Wi-Fi during a read, reconnect and retry. Repeat cold launch and scrolling with large text, reduced motion and TalkBack. Check haptics and optional confirmation sounds under Profile. Schedule and remove a local reminder on a visit more than an hour away.                                                                                                                               |

Remote push still requires an Expo project, matching FCM credentials and server configuration. Reception approval of schedule changes needs a MongoDB replica set. Calls across separate networks may need a TURN relay. Test email delivery separately with a test inbox you control.

Report the screen, taps, expected result, actual result, Redmi model and OS version. Leave out passwords, tokens and personal details.

## Restart after closing the local servers

In the HMS root on the Mac, start the API and web client in separate terminal tabs. Use npm workspaces. Keep MongoDB running locally on port 27017. If a process is already listening on that port or the app port, check it before starting another copy.

```sh
MOBILE_VIDEO=pilot MOBILE_CHECKOUT=sandbox npm run dev:server:local
```

```sh
npm run dev -w @healos/client -- --hostname 127.0.0.1 --port 3000
```

Check `tailscale serve status`. If the private route is absent and port 5001 is the intended development API, restore it with `tailscale serve --bg --https=443 http://127.0.0.1:5001`. In Redmi Chrome, open the HTTPS origin from `mobile-patient/.env.local` followed by `/ready`. Expect success to be true. When finished testing, disable this route with `tailscale serve --https=443 off`.

For another private build, run `npm run apk:android:preview -w @healos/mobile-patient` in a clean build workspace with the Android SDK, JDK and the private HTTPS origin. Keep the test keystore under `~/.healos-android-test-signing` for updates. Never distribute the keystore or the password file.

## Preview 5 checks

- Install over Preview 4 to verify the upgrade. Keep the existing app installed so its settings and saved session survive.
- For a remembered account, cancel device unlock and retry. Confirm no records appear before unlock. Check the password sign-in alternative.
- For the first-login card, use a verified synthetic patient without an existing alert preference or active push enrollment. Choose **Not now** and reopen the app. Enable alerts later in **Profile**. Android may already have granted permission to this installation.
- Verify **Home**, **Care**, **Records**, **Health** and **Profile**. Compare the appointment date and price with the web portal. Edit a booking on the review step before confirming. Use sandbox checkout only.
- Test a doctor reply, report upload, prescription checklist, calendar export and video call. Use synthetic records throughout.
