#!/usr/bin/env bash
# Compile the test fixture with the runner's Android SDK.
set -euo pipefail
src=$(cd "$(dirname "$0")" && pwd)
output=$(realpath -m "${1:?output apk}")
sdk="${ANDROID_JAR:-$ANDROID_HOME/platforms/android-35/android.jar}"
tools="${BUILD_TOOLS:-$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
mkdir classes dex
if [[ -n "${ECJ_JAR:-}" ]]; then
  java -jar "$ECJ_JAR" -1.8 -classpath "$sdk" -d classes "$src/Probe.java"
else
  javac --release 8 -classpath "$sdk" -d classes "$src/Probe.java"
fi
"$tools/d8" --min-api 26 --lib "$sdk" --output dex classes/org/yhwh/mixprobe/*.class
"$tools/aapt2" link -I "$sdk" --manifest "$src/AndroidManifest.xml" -o probe.apk
zip -qj probe.apk dex/classes.dex
"$tools/zipalign" -f 4 probe.apk aligned.apk
keytool -genkeypair -alias fixture -keyalg RSA -validity 2 -dname CN=Fixture -keystore test.p12 -storepass fixture >/dev/null 2>&1
"$tools/apksigner" sign --ks test.p12 --ks-pass pass:fixture --out "$output" aligned.apk
