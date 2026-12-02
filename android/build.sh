#!/usr/bin/env bash
# Builds the Android / Android TV app straight from the SDK tools (no Gradle).
# Needs: JDK 17+, Android SDK with build-tools 34.0.0 and platforms/android-34.
# Output: android/build/live-tv.apk, also copied to public/live-tv.apk so the site serves it.
set -euo pipefail

cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-${LOCALAPPDATA:-$HOME}/Android/Sdk}"
BT="$SDK/build-tools/34.0.0"
JAR="$SDK/platforms/android-34/android.jar"
EXE=""; [[ -f "$BT/aapt2.exe" ]] && EXE=".exe"
BAT=""; [[ -f "$BT/d8.bat" ]] && BAT=".bat"

# Release signing key. Keep keystore/ safe: updates must be signed with the same key.
KS=keystore/live-tv.jks
PASS_FILE=keystore/password.txt
if [[ ! -f "$KS" ]]; then
  mkdir -p keystore
  head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' > "$PASS_FILE"
  keytool -genkeypair -keystore "$KS" -alias livetv -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$(cat "$PASS_FILE")" -keypass "$(cat "$PASS_FILE")" \
    -dname "CN=Live TV, O=Ajay Choudhary" >/dev/null
  echo "Created signing key in android/$KS"
fi
PASS="$(cat "$PASS_FILE")"

rm -rf build && mkdir -p build/res build/classes build/dex

"$BT/aapt2$EXE" compile --dir res -o build/res/compiled.zip
"$BT/aapt2$EXE" link -I "$JAR" --manifest AndroidManifest.xml \
  -o build/unsigned.apk --java build/gen build/res/compiled.zip --auto-add-overlay

javac -source 8 -target 8 -Xlint:-options -encoding UTF-8 -bootclasspath "$JAR" -classpath "$JAR" \
  -d build/classes $(find src build/gen -name '*.java')

"$BT/d8$BAT" --release --min-api 21 --lib "$JAR" --output build/dex $(find build/classes -name '*.class')
(cd build/dex && jar -u -M -f ../unsigned.apk classes.dex)

"$BT/zipalign$EXE" -f -p 4 build/unsigned.apk build/aligned.apk
"$BT/apksigner$BAT" sign --ks "$KS" --ks-key-alias livetv --ks-pass "pass:$PASS" --key-pass "pass:$PASS" \
  --out build/live-tv.apk build/aligned.apk
"$BT/apksigner$BAT" verify build/live-tv.apk

cp build/live-tv.apk ../public/live-tv.apk
ls -la build/live-tv.apk
