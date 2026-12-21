#!/usr/bin/env bash
# Installs the debug APK, opens each tab and saves screenshots to shots/.
set -euo pipefail
mkdir -p shots
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n com.premierwoodworking.qc/.MainActivity
sleep 12
adb exec-out screencap -p > shots/01-open.png
# The app must still be running (did not crash on start)
adb shell pidof com.premierwoodworking.qc
W=$(adb shell wm size | grep -o '[0-9]*x[0-9]*' | tail -1); X=${W%x*}; Y=${W#*x}
TABY=$((Y - Y / 22))
for i in 1 2 3; do
  adb shell input tap $((X * (2 * i + 1) / 8)) $TABY
  sleep 4
  adb exec-out screencap -p > shots/0$((i + 1))-tab$i.png
done
adb logcat -d -s Capacitor/Console:* chromium:* > shots/console.txt || true
adb shell pidof com.premierwoodworking.qc
echo "Smoke test OK"
