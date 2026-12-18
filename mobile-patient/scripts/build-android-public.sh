#!/bin/sh
# Run through npm from the mobile workspace with the Android SDK on disk.
set -eu

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
if [ -z "${JAVA_HOME:-}" ] && [ -d "/Applications/Android Studio.app/Contents/jbr/Contents/Home" ]; then
  export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
fi
if [ -n "${JAVA_HOME:-}" ]; then export PATH="$JAVA_HOME/bin:$PATH"; fi

signing_dir="${HEALOS_ANDROID_SIGNING_DIR:-$HOME/.healos-android-signing}"
build_tools="$ANDROID_HOME/build-tools/${ANDROID_BUILD_TOOLS_VERSION:-37.0.0}"
signer="$build_tools/apksigner"
test -r "$signing_dir/patient-release.p12"
test -r "$signing_dir/patient-release-password.txt"
test -x "$signer"

export HEALOS_ANDROID_RELEASE=1 EXPO_NO_DOTENV=1 NODE_ENV=production
export NODE_PATH="$PWD/node_modules"
: "${EXPO_PUBLIC_API_ORIGIN:=https://healos.onrender.com}"
: "${EXPO_PUBLIC_PORTAL_ORIGIN:=https://healos-theta.vercel.app}"
export EXPO_PUBLIC_API_ORIGIN EXPO_PUBLIC_PORTAL_ORIGIN
node scripts/check-production.cjs
if [ "${HEALOS_CHECK_ONLY:-0}" = 1 ]; then
  echo "Public Android client configuration verified."
  exit 0
fi

npm run build -w @healos/shared
expo prebuild --no-install --platform android
(
  cd android
  "${GRADLE_BIN:-./gradlew}" :app:createBundleReleaseJsAndAssets --rerun :app:assembleRelease \
    --max-workers=2 "-PreactNativeArchitectures=${ANDROID_ABIS:-arm64-v8a}" --no-daemon --console=plain
)

mkdir -p dist/apk
source=android/app/build/outputs/apk/release/app-release.apk
staging=$(mktemp -d dist/apk/public.XXXXXX)
apk="$staging/HealOS-Patient-Android.apk"
"$signer" sign --ks "$signing_dir/patient-release.p12" --ks-key-alias healos-patient-release \
  --ks-pass "file:$signing_dir/patient-release-password.txt" --out "$apk" "$source"
certificate=$("$signer" verify --print-certs "$apk")
printf '%s\n' "$certificate" | grep -q 'certificate SHA-256 digest: 0963578ecaca967b16b9a473cda80305ca6e5b992c031cbefe648bed0963aedc$'
badging=$("$build_tools/aapt" dump badging "$apk")
manifest=$("$build_tools/aapt" dump xmltree "$apk" AndroidManifest.xml)
printf '%s\n' "$badging" | grep -q "^package: name='com.healos.patient' versionCode='5' versionName='0.4.0'"
printf '%s\n' "$manifest" | grep -q 'android:allowBackup.*0x0$'
if printf '%s\n' "$badging" | grep -q '^application-debuggable' ||
  printf '%s\n' "$manifest" | grep -Eq 'exp\+healos-patient|READ_MEDIA_IMAGES|READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|SYSTEM_ALERT_WINDOW|android:debuggable.*0xffffffff'; then
  printf '%s\n' 'Unexpected Android permissions or development launcher.' >&2
  exit 1
fi
mv "$apk" dist/apk/HealOS-Patient-Android.apk
(cd dist/apk && shasum -a 256 HealOS-Patient-Android.apk > HealOS-Patient-Android.apk.sha256)
printf '%s\n' "Signed Android release at dist/apk/HealOS-Patient-Android.apk"
