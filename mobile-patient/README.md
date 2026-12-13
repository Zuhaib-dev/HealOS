# HealOS Patient Mobile

This Android-first Expo and TypeScript app uses the same Express API and MongoDB accounts as the web app. Phase 1 covers registration, email verification, password sign-in and recovery, session management and patient onboarding. It stops at a signed-in confirmation. The [roadmap](./ROADMAP.md) tracks the clinical screens and release checks.

## Run from the repository root

Use Node 22.13+ on 22.x, 24.3+ on 24.x or 26+ with npm 10+. On a fresh checkout run `npm ci` once at the root. Use the root lockfile and the workspace scripts. Turbo builds the shared contracts for development.

Use synthetic accounts and a local MongoDB instance. Run each command in its own terminal. The web client is optional when working on mobile.

```sh
MONGODB_URI=mongodb://127.0.0.1:27017/healos_mobile_development HEALOS_BIND_HOST=127.0.0.1 npm run dev:server
npm run dev:mobile
npm run dev:client
```

Open [the web login](http://localhost:3000/login) or scan Metro’s QR code with [Expo Go](https://expo.dev/go) for SDK 58. Reload the app after changing the API origin. **Check connection** sends an anonymous request to `GET /health`. A successful check only confirms that Express responded. Sign-in also needs MongoDB. Registration and recovery require a server-side mail provider (Gmail API, Resend or SMTP). The server never prints a fallback code.

## Connect a phone to Express

Expo Go downloads the app from Metro on port 8081. The phone needs a separate connection to Express on port 5001.

**Physical Android with USB on macOS** — enable USB debugging, connect the phone to a trusted development Mac and authorize the computer on the phone. Leave the API origin unset. Run these commands and confirm the phone is listed as `device`.

```sh
"$HOME/Library/Android/sdk/platform-tools/adb" devices
"$HOME/Library/Android/sdk/platform-tools/adb" reverse tcp:5001 tcp:5001
```

Reload Expo Go and tap **Check connection**. This forwards the phone’s loopback port to the local server. When finished, run `adb reverse --remove tcp:5001` using the same executable and disable debugging.

| Target                                                  | Express origin                                                      |
| ------------------------------------------------------- | ------------------------------------------------------------------- |
| Android over USB with reverse forwarding, iOS simulator | Debug default `http://127.0.0.1:5001`                               |
| Android Studio emulator                                 | Set `EXPO_PUBLIC_API_ORIGIN=http://10.0.2.2:5001` in debug          |
| Phone over Wi-Fi or any release build                   | Set `EXPO_PUBLIC_API_ORIGIN` to an approved, reachable HTTPS origin |

For an override, copy [the example](./.env.example) to `mobile-patient/.env.local`. Supply the origin alone, without credentials, paths, queries or fragments. Plain HTTP to a LAN address is rejected. Release builds require HTTPS. Expo embeds [public variables](https://docs.expo.dev/guides/environment-variables/) in the app. Keep database URLs, provider keys and server secrets out of this workspace.

## Account and privacy behavior

- Sign in with a verified patient account, or create an account using a test mailbox. Verification and password reset codes are single-use, purpose-bound and valid for ten minutes. Request a fresh code if the server was upgraded while verification was pending.
- A verified `USER` can become a `PATIENT` by entering a date of birth. Emergency contact name and phone are an optional pair. Staff accounts cannot open patient sessions. The app only receives an account ID, role, verification flag and profile completion flag with its credentials.
- Express issues ten-minute access tokens and rotates a separate refresh token. A sign-in expires after 30 days by default (`MOBILE_SESSION_DAYS`). Use distinct, randomly generated `JWT_SECRET` and `JWT_REFRESH_SECRET` values on the server. Reuse of a rotated token revokes that sign-in. Password reset revokes all sessions for that account.
- The app keeps credentials in memory by default. **Remember me** stores only the refresh token and API origin in SecureStore and requires device authentication to return. Avoid this option on shared phones. After five minutes idle, the app locks a remembered session or signs out. Offline sign-out clears local access, but server revocation requires connectivity. A disconnected session can remain valid until expiration or revocation.
- Native routes use `POST /api/v1/auth/mobile/{register,verify-otp,login,reset-password,refresh,logout}`. Resend and forgot-password share the web endpoints. The mobile access token permits only `GET /api/v1/auth/me` and `PUT /api/v1/onboarding/patient-profile`. Onboarding replaces the credentials and rechecks the account. See the [shared schemas](../packages/shared/src/patient-auth.ts).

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
