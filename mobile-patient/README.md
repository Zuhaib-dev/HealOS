# HealOS Patient Mobile

The Android-first Expo preview makes one anonymous request to the existing Express `GET /health` route when you tap **Check connection**. A successful result means the HealOS process responded. MongoDB readiness, sign-in and patient features are separate milestones in the [architecture review and roadmap](./ROADMAP.md).

## Run from the repository root

Use Node 22.13+ on 22.x, 24.3+ on 24.x or 26+, with npm 10+. Use the root lockfile. The scripts use a POSIX shell, as do the web scripts.

```sh
npm ci
npm run dev:mobile
```

For Android, start an Android Studio emulator and press **a** in Expo, or run `npm run android -w @healos/mobile-patient` instead of the second command. On macOS with Xcode and an iOS simulator, use **i** or `npm run ios -w @healos/mobile-patient`. Use an [Expo Go](https://expo.dev/go) version compatible with SDK 58 or a compatible development build.

Start the API separately with `npm run dev:server` using an isolated development database and synthetic data. The app opens without a server. With the API offline the check fails safely and can be retried.

| Target                    | Express origin                                           |
| ------------------------- | -------------------------------------------------------- |
| Android emulator, debug   | `http://10.0.2.2:5001`                                   |
| iOS simulator, debug      | `http://127.0.0.1:5001`                                  |
| Physical phone or release | Set `EXPO_PUBLIC_API_ORIGIN` to a reachable HTTPS origin |

For an override, copy [the example](./.env.example) to `mobile-patient/.env.local`, uncomment the variable and replace the example with an approved HTTPS development origin. Omit paths such as `/api/v1`, credentials, query parameters and fragments. Reload Expo after changes. Release builds have no default address. The local HTTP defaults apply only to the anonymous debug check.

Expo embeds [public variables](https://docs.expo.dev/guides/environment-variables/) in the app. Never copy the repository or server environment files here. Keep secrets, MongoDB access, provider keys and signing credentials outside the bundle. The native identifiers ending in `.dev` are provisional.

## Verify

```sh
npm run lint -w @healos/mobile-patient
npm run typecheck -w @healos/mobile-patient
npm test -w @healos/mobile-patient
npm run export -w @healos/mobile-patient
```

The npm scripts set `NODE_PATH` for Expo only. This lets the hoisted Metro tooling find the workspace-local Expo package while web and native use separate React versions. Use the scripts above when starting Metro or exporting. Turbo runs mobile lint and typecheck alongside the other packages. CI runs the connection tests with mocked requests and exports both native bundles to the ignored `dist/` directory. Native installation, signing and device checks are separate steps.
