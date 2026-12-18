#!/bin/sh
# Local test variant. Build without a development launcher or a production signing key.
set -eu
umask 077
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
if [ -z "${JAVA_HOME:-}" ] && [ -d "/Applications/Android Studio.app/Contents/jbr/Contents/Home" ]; then
  export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
fi
if [ -n "${JAVA_HOME:-}" ]; then export PATH="$JAVA_HOME/bin:$PATH"; fi
export NODE_PATH="$PWD/node_modules" NODE_ENV=production EXPO_NO_DOTENV=1
export EXPO_PUBLIC_PRIVATE_TEST=1
if [ -z "${EXPO_PUBLIC_API_ORIGIN:-}" ]; then
  EXPO_PUBLIC_API_ORIGIN=$(node -e 'process.stdout.write(require("node:util").parseEnv(require("node:fs").readFileSync(".env.local","utf8")).EXPO_PUBLIC_API_ORIGIN || "")')
  export EXPO_PUBLIC_API_ORIGIN
fi
unset EXPO_PUBLIC_PORTAL_ORIGIN
# Use an explicit preview configuration, never inherit public release credentials.
unset EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID EXPO_PUBLIC_EXPO_PROJECT_ID HEALOS_GOOGLE_SERVICES_FILE
if [ -f .env.preview.local ]; then
  for name in EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID EXPO_PUBLIC_EXPO_PROJECT_ID HEALOS_GOOGLE_SERVICES_FILE; do
    value=$(node -e 'process.stdout.write(require("node:util").parseEnv(require("node:fs").readFileSync(".env.preview.local","utf8"))[process.argv[1]] || "")' "$name")
    if [ -n "$value" ]; then export "$name=$value"; fi
  done
fi
tools="$ANDROID_HOME/build-tools/${ANDROID_BUILD_TOOLS_VERSION:-37.0.0}"
signing="${HEALOS_TEST_SIGNING_DIR:-$HOME/.healos-android-test-signing}"
mkdir -p "$signing"
key="$signing/preview.p12"
password="$signing/preview-password.txt"
if [ ! -f "$key" ]; then
  if [ ! -f "$password" ]; then openssl rand -hex 32 > "$password"; fi
  keytool -genkeypair -keystore "$key" -storetype PKCS12 -storepass:file "$password" \
    -alias healos-preview -dname "CN=HealOS Private Test" -keyalg RSA -keysize 3072 -validity 3650
fi
npm run build -w @healos/shared
node --experimental-strip-types scripts/check-internal.mts
expo prebuild --no-install --platform android
(
  cd android
  "${GRADLE_BIN:-./gradlew}" :app:createBundleReleaseJsAndAssets --rerun :app:assembleRelease \
    --max-workers=2 -PreactNativeArchitectures=arm64-v8a --no-daemon --console=plain
)
mkdir -p dist/apk
apk=dist/apk/HealOS-Test-0.4.0-preview.4-arm64.apk
"$tools/apksigner" sign --ks "$key" --ks-key-alias healos-preview --ks-pass "file:$password" \
  --out "$apk" android/app/build/outputs/apk/release/app-release.apk
"$tools/apksigner" verify --print-certs "$apk"
badging=$("$tools/aapt" dump badging "$apk")
manifest=$("$tools/aapt" dump xmltree "$apk" AndroidManifest.xml)
printf '%s\n' "$badging" | grep -q "^package: name='com.healos.patient.preview' versionCode='7' versionName='0.4.0-preview.4'"
printf '%s\n' "$badging" | grep -q "^application-label:'HealOS Test'"
printf '%s\n' "$manifest" | grep -q 'android:allowBackup.*0x0$'
if printf '%s\n' "$manifest" | grep -Eq 'exp\+healos-patient|READ_MEDIA_IMAGES|READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|SYSTEM_ALERT_WINDOW|android:debuggable.*0xffffffff'; then
  echo 'Unexpected permissions or debug support in private build' >&2
  exit 1
fi
(cd dist/apk && shasum -a 256 "$(basename "$apk")" > "$(basename "$apk").sha256")
printf 'Verified private APK %s\n' "$apk"
