#!/bin/sh
# Run from the repository root. Reconnect a paired Android device without
# exposing Express to the LAN or reading any account details.
set -eu

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

adb=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-"$HOME/Library/Android/sdk"}}/platform-tools/adb
if [ ! -x "$adb" ]; then
  adb=$(command -v adb) || fail 'Install Android SDK Platform-Tools in Android Studio and set ANDROID_HOME.'
fi

health=$(curl -fsS --noproxy '*' --max-time 5 http://127.0.0.1:5001/health) ||
  fail 'Start Express in a separate terminal with npm run dev:server:local and try again.'
case "$health" in
  *'HealOS v'*) ;;
  *) fail 'Port 5001 did not respond as HealOS. Check which server is running.' ;;
esac

devices=$("$adb" devices)
count=$(printf '%s\n' "$devices" | awk 'NR>1 && NF>=2 {n++} END {print n+0}')
case "$count" in
  0) fail 'No Android device connected. On the same Wi-Fi, enable Wireless debugging and pair in Android Studio.' ;;
  1) ;;
  *) fail 'More than one device is attached. Close emulators and disconnect other devices, then retry.' ;;
esac
serial=$(printf '%s\n' "$devices" | awk 'NR>1 && $2=="device" {print $1}')
[ -n "$serial" ] || fail 'Device offline or unauthorized. Unlock it and reconnect Wireless debugging or approve USB debugging.'

mapping=$("$adb" -s "$serial" reverse --list)
target=$(printf '%s\n' "$mapping" | awk '$2=="tcp:5001" {print $3}')
case "$target" in
  tcp:5001) ;;
  '') "$adb" -s "$serial" reverse --no-rebind tcp:5001 tcp:5001 >/dev/null ;;
  *) fail 'Android port 5001 is already forwarded elsewhere. No mapping was replaced.' ;;
esac

# Keep stdin open long enough for Android toybox nc to receive the response.
response=$("$adb" -s "$serial" shell '(printf "GET /health HTTP/1.1\r\nHost: 127.0.0.1:5001\r\nConnection: close\r\n\r\n"; sleep 1) | toybox nc -w 5 127.0.0.1 5001')
case "$response" in
  *'200 OK'*'HealOS v'*) printf '%s\n' 'Android reached HealOS on port 5001. Open Expo Go and tap Check connection.' ;;
  *) fail 'Forwarding is set, but the phone probe did not confirm HealOS. Try Check connection in Expo Go.' ;;
esac
